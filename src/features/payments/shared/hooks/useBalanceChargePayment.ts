'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { isAddress, type Address } from 'viem'
import type { TransactionIntentStatus } from '@/constants/api-enums.generated'
import { TRANSACTIONS } from '@/constants/query.consts'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN } from '@/constants/zerodev.consts'
import { useWallet } from '@/hooks/wallet/useWallet'
import { chargesApi } from '@/services/charges'
import { notifyHaptic } from '@/utils/haptics'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'
import { chargeProgress } from '../utils/charge-progress'
import { chargeOrderState, type PendingChargeSend } from '../utils/pending-charge-send'
import { usePaymentRecorder } from './usePaymentRecorder'
import { usePendingChargeSend } from './usePendingChargeSend'

const SETTLE_POLL_MS = 3_000

/** A payment this device started, kept until the charge shows it, so a reload never offers Pay again. */
type ChargePaymentHold = { source: 'balance' | 'rhino'; paidUsdAtSend: number; txHash?: string }

const holdKey = (scope: string, chargeId: string) => `${scope}-paid:${chargeId}`
const readHold = (key: string): ChargePaymentHold | null => {
    try {
        if (typeof window === 'undefined') return null
        const raw = window.sessionStorage.getItem(key)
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
    try {
        if (typeof window === 'undefined') return
        if (hold) window.sessionStorage.setItem(key, JSON.stringify(hold))
        else window.sessionStorage.removeItem(key)
    } catch {
        // ignore storage quota / private mode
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
    exact = false,
    errors,
    onPaid,
    onPayTapped,
    onSubmitted,
}: {
    /** what the charge pays for: names the stored hold and the pending send */
    scope: string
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
    /**
     * The whole price in one payment: the charge takes no top-up, so Pay is offered only while it is PENDING.
     * What arrived short, or on a closed charge, goes back by itself, and the caller's own answer says so.
     */
    exact?: boolean
    errors: { loadFailed: string; payFailed: string }
    /** reads the caller's own answer again; called on every step of a payment, and while it settles */
    onPaid: () => void
    onPayTapped?: () => void
    onSubmitted?: () => void
}) {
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
        staleTime: 0,
        refetchOnMount: 'always',
    })

    const hasFreshCharge = chargeUpdatedAt >= mountStartedAt.current && !isChargeError && !!charge
    const freshCharge = hasFreshCharge ? charge : undefined
    // until the charge is read, only what is left: never the full price after a part of it arrived
    const progress = chargeProgress(freshCharge, freshCharge ? requiredUsd : leftUsd)

    // While the API says money is on its way, a closed charge is not an answer yet: wait for the one that is.
    const isTerminalUnpayable =
        (progress.isTerminalUnpayable && apiStatus !== 'PROCESSING') ||
        (!hasFreshCharge && (apiStatus === 'CANCELLED' || apiStatus === 'FAILED'))

    // Release a hold on a short-settled charge ONLY once the fresh charge's settledUsd rises past paidUsdAtSend.
    const holdSupersededByNewShort =
        hold !== null && hasFreshCharge && progress.isShortSettled && progress.settledUsd > hold.paidUsdAtSend
    useEffect(() => {
        if (holdSupersededByNewShort) persistHold(null)
    }, [holdSupersededByNewShort, persistHold])

    const activeHold = hold !== null && !holdSupersededByNewShort
    const isWaitingForUnlock = hasFreshCharge && progress.isFullyPaid

    // Short-settled top-up recovery: a COMPLETED-short charge must NOT return 'completed' for a new top-up txHash;
    // return 'unbooked' so decideRecovery calls recordFoundPayment, or 'settling' if already recorded.
    const readOrder = useCallback(
        async (send: PendingChargeSend) => {
            const found = await chargesApi.get(send.chargeId)
            const p = chargeProgress(found, requiredUsd)
            if (p.isFullyPaid) return { state: 'completed' as const, show: () => {} }
            if (found.status === 'COMPLETED' && p.isShortSettled) {
                const txHash = send.txHash?.toLowerCase()
                const matched = txHash
                    ? (found.payments ?? []).find((pay) => pay.payerTransactionHash?.toLowerCase() === txHash)
                    : undefined
                if (matched?.status === 'SUCCESSFUL') return { state: 'completed' as const, show: () => {} }
                if (matched?.status === 'PENDING') return { state: 'settling' as const, show: () => {} }
                return { state: 'unbooked' as const, show: () => {} }
            }
            return { state: chargeOrderState(found.status), show: () => {} }
        },
        [requiredUsd]
    )

    const recordFoundPayment = useCallback(
        async ({ chargeId: id }: PendingChargeSend, txHash: string) => {
            await recordPayment({
                chargeId: id,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: address as Address,
            })
            return () => {
                persistHold({ source: 'balance', paidUsdAtSend: progress.settledUsd, txHash })
                onPaid()
            }
        },
        [recordPayment, address, progress.settledUsd, persistHold, onPaid]
    )

    const noop = useCallback(() => {}, [])
    // The recovery ends here only when Pay may come back: nothing moved, or the money is back.
    const handleRecoveryError = useCallback(
        (err: { showError: boolean; errorMessage: string }) => {
            if (!err.showError || !err.errorMessage) return
            persistHold(null)
            setPayError(err.errorMessage)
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
                persistHold({ source: 'balance', paidUsdAtSend: progress.settledUsd })
                onPaid()
            }
        },
        setIsPaymentStatusUnknown: (unknown) => {
            if (unknown) persistHold({ source: 'balance', paidUsdAtSend: progress.settledUsd })
        },
        setCurrentView: noop,
        setError: handleRecoveryError,
    })

    const { clear: clearPendingSend } = pendingSend
    useEffect(() => {
        if (holdSupersededByNewShort || isWaitingForUnlock) clearPendingSend()
    }, [holdSupersededByNewShort, isWaitingForUnlock, clearPendingSend])

    // The API knows of money on its way before the charge does: a transfer Rhino has seen, or a top-up not booked yet.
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
            progress.isProcessing ||
            apiProcessing ||
            isWaitingForUnlock ||
            (exact && progress.status === 'COMPLETED') ||
            externalInFlight)

    const remainingUsd = progress.outstandingUsd
    const isPayable =
        hasFreshCharge &&
        !isTerminalUnpayable &&
        !isSettling &&
        remainingUsd > 0 &&
        (!exact || progress.status === 'PENDING')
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
        if (!pendingSend.claim()) return
        onPayTapped?.()
        setIsPaying(true)
        setPayError(null)
        let paidAtStart = progress.settledUsd
        try {
            // Refetch the charge immediately before sendMoney and confirm outstanding > 0.
            const latest = await chargesApi.get(chargeId)
            queryClient.setQueryData([`${scope}-charge`, chargeId], latest)
            const latestProgress = chargeProgress(latest, requiredUsd)
            paidAtStart = latestProgress.settledUsd
            if (latestProgress.isTerminalUnpayable) {
                return
            }
            if (latestProgress.isProcessing || latestProgress.isFullyPaid || latestProgress.outstandingUsd <= 0) {
                persistHold({ source: 'balance', paidUsdAtSend: paidAtStart })
                onPaid()
                return
            }
            // read again right before the money moves: the charge can have been paid or closed on another device
            if (exact && latest.status !== 'PENDING') {
                onPaid()
                return
            }
            const latestRecipient = latest.requestLink?.recipientAddress
            if (!latestRecipient || !isAddress(latestRecipient)) {
                setPayError(errors.loadFailed)
                return
            }

            pendingSend.begin(chargeId)
            const txResult = await sendMoney(latestRecipient, String(latestProgress.outstandingUsd), {
                kind: 'REQUEST_PAY',
                chargeId,
                onBroadcast: pendingSend.onBroadcast,
            })
            // this pay ends on no success screen, so it keeps the buzz sendMoney used to give every send
            notifyHaptic('success')
            const { hash, source } = resolveSettledTxHash(txResult, `${scope}-payment`)
            onSubmitted?.()
            persistHold({ source: 'balance', paidUsdAtSend: paidAtStart, txHash: hash })
            if (source !== 'userOpHash') pendingSend.markSent(hash)
            else pendingSend.markPostSend()

            await recordPayment({
                chargeId,
                chainId: PEANUT_WALLET_CHAIN.id.toString(),
                txHash: hash,
                tokenAddress: PEANUT_WALLET_TOKEN as Address,
                payerAddress: address,
            })
            // Keep the localStorage pending-send marker on short-settled top-ups until settlement raises paidUsd
            // (relaunching drops sessionStorage while backend status stays COMPLETED during top-up validation).
            if (!latestProgress.isShortSettled) {
                pendingSend.clear()
            }
            queryClient.invalidateQueries({ queryKey: [`${scope}-charge`, chargeId] })
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            queryClient.invalidateQueries({ queryKey: ['balance'] })
            onPaid()
        } catch (err) {
            // After sendMoney may have broadcast/mined, never re-enable Pay: reconcile the same charge instead.
            if (pendingSend.mayHaveSent(err)) {
                persistHold({ source: 'balance', paidUsdAtSend: paidAtStart })
                await pendingSend.recover()
                return
            }
            pendingSend.clear()
            setPayError(errors.payFailed)
        } finally {
            pendingSend.release()
            setIsPaying(false)
        }
    }

    return {
        hasFreshCharge,
        isChargeError,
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
