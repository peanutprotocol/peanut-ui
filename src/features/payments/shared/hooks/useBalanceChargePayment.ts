'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isAddress, type Address } from 'viem'
import type { TransactionIntentStatus } from '@/constants/api-enums.generated'
import { TRANSACTIONS } from '@/constants/query.consts'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN } from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { useWallet } from '@/hooks/wallet/useWallet'
import { createMoney } from '@/lib/money'
import { chargesApi } from '@/services/charges'
import type { TRequestChargeResponse } from '@/services/services.types'
import { holdUnlockPayment, releaseUnlockPayment } from '@/services/unlock-payment'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'
import { notifyHaptic } from '@/utils/haptics'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'
import { chargeProgress } from '../utils/charge-progress'
import { isPastWaitWindow, unlockOrderState, type PendingChargeSend } from '../utils/pending-charge-send'
import { usePaymentRecorder } from './usePaymentRecorder'
import { usePendingChargeSend } from './usePendingChargeSend'

const SETTLE_POLL_MS = 3_000

/** A payment this device started, kept until the charge shows it, so a reload never offers Pay again. */
type ChargePaymentHold = { source: 'balance' | 'rhino'; paidUsdAtSend: number; txHash?: string }

const holdKey = (scope: string, chargeId: string) => `${scope}-paid:${chargeId}`
const readHold = (key: string): ChargePaymentHold | null => {
    try {
        if (typeof window === 'undefined') return null
        const raw = readStoredValue(key) ?? readStoredValue(key, 'sessionStorage')
        if (!raw) return null
        if (raw === '1') return { source: 'balance', paidUsdAtSend: 0 }
        const parsed = JSON.parse(raw) as Partial<ChargePaymentHold>
        return typeof parsed.paidUsdAtSend === 'number'
            ? {
                  source: parsed.source === 'rhino' ? 'rhino' : 'balance',
                  paidUsdAtSend: parsed.paidUsdAtSend,
                  txHash: parsed.txHash,
              }
            : null
    } catch {
        return null
    }
}
const writeHold = (key: string, hold: ChargePaymentHold | null) => {
    // A balance hold must survive as long as the device id, even if the user-scoped marker is unavailable.
    if (hold) {
        const raw = JSON.stringify(hold)
        if (hold.source === 'balance') writeStoredValue(key, raw)
        writeStoredValue(key, raw, 'sessionStorage')
    } else {
        removeStoredValue(key)
        removeStoredValue(key, 'sessionStorage')
    }
}

/**
 * The id under which this device holds the payment at the API (services/unlock-payment.ts). Kept until the API took it
 * back, so a reload or a lost answer never leaves a hold that nobody can give back.
 */
const deviceHolds = new Map<string, string>()
const readDeviceHold = (key: string): string | null => {
    try {
        return window.localStorage.getItem(key) ?? deviceHolds.get(key) ?? null
    } catch {
        return deviceHolds.get(key) ?? null
    }
}
const writeDeviceHold = (key: string, holdId: string | null) => {
    // A successful write belongs to storage. Another tab can remove it.
    deviceHolds.delete(key)
    try {
        if (holdId) window.localStorage.setItem(key, holdId)
        else window.localStorage.removeItem(key)
    } catch {
        if (holdId) deviceHolds.set(key, holdId)
    }
}

/**
 * Pays a charge the API made, payable to Peanut's own account, from the Peanut balance: the account unlock and a
 * paid bank account. What is due comes only from the charge read on this mount, never from a cached answer, and it
 * is read again right before the money moves. While a payment is on its way, the charge and the caller's own answer
 * (`onPaid`) are polled, and Pay stays off: a payment with no answer yet is never offered again.
 */
export function useBalanceChargePayment({
    scope,
    chargeId,
    requiredUsd,
    leftUsd = requiredUsd,
    apiStatus,
    apiPaidUsd = 0,
    externalInFlight = false,
    pollMs = SETTLE_POLL_MS,
    accountTarget,
    errors,
    onPaid,
    onPayTapped,
    onSubmitted,
    onHoldRefused,
}: {
    /** what the charge pays for: names the stored hold and the pending send */
    scope: 'kyc-gate' | 'bank-account'
    chargeId: string
    /** the price */
    requiredUsd: number
    /** what the caller's own API answer says is left of it, until the charge is read */
    leftUsd?: number
    /** the payment as the caller's own API answer has it; it can know of money before the charge does */
    apiStatus?: TransactionIntentStatus
    apiPaidUsd?: number
    /** money is on its way from outside the balance */
    externalInFlight?: boolean
    /** how often the charge and `onPaid` are read while a payment settles */
    pollMs?: number
    /** The account id for a renewal, or the corridor for an opening, to find an unbooked send on return. */
    accountTarget?: string
    errors: { loadFailed: string; payFailed: string }
    /** reads the caller's own answer again; called on every step of a payment, and while it settles */
    onPaid: () => void
    onPayTapped?: () => void
    onSubmitted?: () => void
    /** the API gave this device no reservation, so nothing was signed */
    onHoldRefused?: () => void
}) {
    const exact = scope === 'bank-account'
    const deviceKey = `${scope}-device-hold:${chargeId}`
    const [unsupported, setUnsupported] = useState(false)
    const { user } = useAuth()
    const userId = user?.user?.userId
    const recordedHash = useRef<string | undefined>(undefined)
    const onPaidRef = useRef(onPaid)
    onPaidRef.current = onPaid
    const queryClient = useQueryClient()
    const mountStartedAt = useRef(Date.now())
    const storageKey = holdKey(scope, chargeId)
    const [isPaying, setIsPaying] = useState(false)
    const [hold, setHold] = useState<ChargePaymentHold | null>(() => readHold(storageKey))
    const [payError, setPayError] = useState<string | null>(null)
    const { address, sendMoney } = useWallet()
    const { recordPayment } = usePaymentRecorder()

    const persistHold = useCallback(
        (next: ChargePaymentHold | null) => {
            writeHold(storageKey, next)
            setHold(next)
        },
        [storageKey]
    )

    // Always fetch fresh charge status + settledAmount on this mount so we never act on stale cached state.
    const {
        data: charge,
        dataUpdatedAt: chargeUpdatedAt,
        isFetching: isChargeFetching,
        isError: isChargeError,
        refetch: refetchCharge,
    } = useQuery({
        queryKey: [`${scope}-charge`, chargeId],
        queryFn: () => chargesApi.get(chargeId),
        ...(exact && { retry: false }),
        staleTime: 0,
        refetchOnMount: 'always',
    })

    const hasFreshCharge = chargeUpdatedAt >= mountStartedAt.current && !isChargeError && !!charge
    const freshCharge = hasFreshCharge ? charge : undefined
    // until the charge is read, only what is left: never the full price after a part of it arrived
    const progress = chargeProgress(freshCharge, freshCharge ? requiredUsd : leftUsd)

    // While the API says money is on its way, a closed charge is not an answer yet: wait for the one that is.
    const isTerminalUnpayable =
        (progress.isTerminalUnpayable && (exact || apiStatus !== 'PROCESSING')) ||
        (!hasFreshCharge && (apiStatus === 'CANCELLED' || apiStatus === 'FAILED'))

    // Release a hold on a short-settled charge ONLY once the fresh charge's settledUsd rises past paidUsdAtSend.
    const holdSupersededByNewShort =
        hold?.source === 'rhino' &&
        hasFreshCharge &&
        progress.isShortSettled &&
        progress.settledUsd > hold.paidUsdAtSend
    useEffect(() => {
        if (holdSupersededByNewShort) persistHold(null)
    }, [holdSupersededByNewShort, persistHold])

    const activeHold = hold !== null && !holdSupersededByNewShort
    const isWaitingForUnlock = !exact && hasFreshCharge && progress.isFullyPaid

    const readOrder = useCallback(async (send: PendingChargeSend) => {
        const found = await chargesApi.get(send.chargeId)
        return { state: unlockOrderState(found, send.txHash, recordedHash.current) }
    }, [])

    const recordFoundPayment = useCallback(
        async ({ chargeId: id, paidUsdAtSend }: PendingChargeSend, txHash: string) => {
            await recordPayment({
                chargeId: id,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: address as Address,
            })
            return () => {
                persistHold({ source: 'balance', paidUsdAtSend: paidUsdAtSend ?? hold?.paidUsdAtSend ?? 0, txHash })
                onPaid()
            }
        },
        [recordPayment, address, hold?.paidUsdAtSend, persistHold, onPaid]
    )

    const noop = useCallback(() => {}, [])
    const handleRecoveryError = useCallback(
        (err: { showError: boolean; errorMessage: string; outcome: string }) => {
            if (err.outcome !== 'not-sent' && err.outcome !== 'returned') return
            persistHold(null)
            if (err.showError && err.errorMessage) setPayError(err.errorMessage)
        },
        [persistHold]
    )

    const pendingSend = usePendingChargeSend({
        intent: `${scope}:${chargeId}`,
        walletAddress: address && isAddress(address) ? address : undefined,
        readOrder,
        recordPayment: recordFoundPayment,
        canResume: exact || !isTerminalUnpayable,
        setIsSuccess: (ok) => {
            if (ok) {
                persistHold(null)
                onPaid()
            }
        },
        setCurrentView: noop,
        setError: handleRecoveryError,
    })

    const { clear: clearPendingSend, marker } = pendingSend
    const balanceHash = marker ? marker.txHash : hold?.source === 'balance' ? hold.txHash : undefined
    const booked = freshCharge && unlockOrderState(freshCharge, balanceHash) === 'completed'
    useEffect(() => {
        if (!booked || isPaying || pendingSend.isRecovering) return
        clearPendingSend()
        persistHold(null)
    }, [booked, clearPendingSend, persistHold, isPaying, pendingSend.isRecovering])

    // Nothing of this device is on its way, so another one may pay. After a reload too: the marker says what was sent.
    const { isPending: isSendPending } = pendingSend
    useEffect(() => {
        // The pending marker is keyed by user, so it is invisible until auth loads.
        if (!userId || isPaying || isSendPending || hold?.source === 'balance') return
        const holdId = readDeviceHold(deviceKey)
        if (!holdId || readStoredValue(storageKey)) return
        releaseUnlockPayment(holdId).then(
            () => {
                // a tap in the meantime has a hold of its own
                if (readDeviceHold(deviceKey) === holdId) writeDeviceHold(deviceKey, null)
                onPaidRef.current()
            },
            // kept: the next payment from this device, or the next visit, gives it back
            () => undefined
        )
    }, [userId, deviceKey, storageKey, isPaying, isSendPending, hold?.source])

    // The API knows of money on its way before the charge does: a transfer Rhino has seen, or a top-up not booked yet.
    const ownAddress = !exact && !!userId && freshCharge?.externalHold === true
    const apiProcessing =
        apiStatus === 'PROCESSING' &&
        (progress.status !== 'COMPLETED' || (progress.isShortSettled && progress.settledUsd <= apiPaidUsd))
    // money that may have left for a charge that closed is still on its way somewhere: never "failed"
    const mayHavePaid = isPaying || activeHold || pendingSend.isPending
    const isSettling =
        (!isTerminalUnpayable || (exact && mayHavePaid)) &&
        (isPaying ||
            activeHold ||
            pendingSend.isPending ||
            (!ownAddress && (progress.isProcessing || apiProcessing)) ||
            isWaitingForUnlock ||
            (exact && progress.status === 'COMPLETED') ||
            externalInFlight)

    const supportsHold = freshCharge?.unlockHoldSupported === true && !unsupported
    const price = exact ? createMoney(requiredUsd, 'USDC', 6) : null
    const matchesPrice = (raw: string | undefined) =>
        !!price && price.minorUnits === createMoney(raw, 'USDC', 6)?.minorUnits
    const matchesOrder = (charge: TRequestChargeResponse) =>
        charge.uuid === chargeId &&
        charge.companyCharge === 'deposit_account' &&
        charge.unlockHoldSupported &&
        matchesPrice(charge.tokenAmount)
    const invalidCharge = exact && freshCharge?.status === 'PENDING' && (!supportsHold || !matchesOrder(freshCharge))
    const remainingUsd = exact ? requiredUsd : progress.outstandingUsd
    const isPayable =
        !!userId &&
        hasFreshCharge &&
        !isTerminalUnpayable &&
        !isSettling &&
        remainingUsd > 0 &&
        (!exact || (progress.status === 'PENDING' && !invalidCharge))
    const rawRecipient = freshCharge?.requestLink?.recipientAddress
    const hasRecipient = !!rawRecipient && isAddress(rawRecipient)

    // While held/settling, poll BOTH the fresh charge and the caller's answer, so PROCESSING -> COMPLETED-short
    // becomes payable without reopening and full settlement moves the caller on.
    useEffect(() => {
        if (!isSettling) return
        const timer = setInterval(() => {
            void refetchCharge()
            onPaid()
        }, pollMs)
        return () => clearInterval(timer)
    }, [isSettling, refetchCharge, onPaid, pollMs])

    const pay = async () => {
        if (isSettling || isChargeFetching || !isPayable || !address || !isAddress(address)) return
        if (!supportsHold || readStoredValue(storageKey) || !pendingSend.claim()) return
        onPayTapped?.()
        setIsPaying(true)
        setPayError(null)
        try {
            const latest = exact ? await chargesApi.get(chargeId) : freshCharge
            if (exact) {
                queryClient.setQueryData([`${scope}-charge`, chargeId], latest)
                if (latest?.status !== 'PENDING') {
                    onPaid()
                    return
                }
                if (!matchesOrder(latest)) {
                    setPayError(errors.loadFailed)
                    return
                }
            }
            const recipientAddress = latest?.requestLink?.recipientAddress
            if (!recipientAddress || !isAddress(recipientAddress)) {
                setPayError(errors.loadFailed)
                return
            }
            const leftOver = readDeviceHold(deviceKey)
            if (leftOver) await releaseUnlockPayment(leftOver)
            // saved before it is asked for: also a hold whose answer is lost can be given back
            const holdId = crypto.randomUUID()
            writeDeviceHold(deviceKey, holdId)
            const held = await holdUnlockPayment(chargeId, holdId)
            if (held === 'unsupported' || !held) {
                writeDeviceHold(deviceKey, null)
                if (held === 'unsupported') setUnsupported(true)
                else onHoldRefused?.()
                // another payment is on its way, or the price arrived: show what the API knows
                void refetchCharge()
                onPaid()
                return
            }
            if (exact && !matchesPrice(held.amountUsd)) {
                setPayError(errors.loadFailed)
                onPaid()
                return
            }
            const paidAtStart = exact
                ? 0
                : Math.max(0, Math.round((progress.obligationUsd - Number(held.amountUsd)) * 100) / 100)

            pendingSend.begin(chargeId, accountTarget, paidAtStart)
            const txResult = await sendMoney(recipientAddress, held.amountUsd, {
                kind: 'REQUEST_PAY',
                chargeId,
                unlockHoldId: holdId,
                onBroadcast: (broadcast) => {
                    pendingSend.onBroadcast(broadcast)
                    persistHold({ source: 'balance', paidUsdAtSend: paidAtStart })
                },
            })
            pendingSend.markPostSend()
            // this pay ends on no success screen, so it keeps the buzz sendMoney used to give every send
            notifyHaptic('success')
            const { hash, source } = resolveSettledTxHash(txResult, `${scope}-payment`)
            onSubmitted?.()
            if (source === 'userOpHash') {
                persistHold({ source: 'balance', paidUsdAtSend: paidAtStart })
                setIsPaying(false)
                await pendingSend.recover()
                return
            }
            pendingSend.markSent(hash)
            persistHold({ source: 'balance', paidUsdAtSend: paidAtStart, txHash: hash })

            await recordPayment({
                chargeId,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash: hash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: address,
            })
            recordedHash.current = hash
            queryClient.invalidateQueries({ queryKey: [`${scope}-charge`, chargeId] })
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            queryClient.invalidateQueries({ queryKey: ['balance'] })
            onPaid()
            setIsPaying(false)
            await pendingSend.recover()
        } catch (err) {
            // After sendMoney may have broadcast/mined, never re-enable Pay: reconcile the same charge instead.
            if (pendingSend.mayHaveSent(err)) {
                setIsPaying(false)
                await pendingSend.recover()
                return
            }
            pendingSend.clear()
            persistHold(null)
            setPayError(errors.payFailed)
        } finally {
            pendingSend.release()
            setIsPaying(false)
        }
    }

    return {
        hasFreshCharge,
        userId,
        supportsHold,
        ownAddress,
        unresolved: mayHavePaid && (isTerminalUnpayable || (!!marker && isPastWaitWindow(marker, Date.now()))),
        isChargeError: isChargeError || invalidCharge,
        isChargeFetching,
        refetchCharge,
        progress,
        remainingUsd,
        isTerminalUnpayable,
        /** money is on its way, or arrived and the caller's answer does not show it yet */
        isSettling,
        /** the charge is paid in full */
        isWaitingForUnlock,
        isPaying,
        isPayable,
        hasRecipient,
        payError,
        pay,
        hold,
        holdSupersededByNewShort,
        persistHold,
    }
}
