'use client'

import posthog from 'posthog-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { isAddress, type Address } from 'viem'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import Card from '@/components/Global/Card'
import NavHeader from '@/components/Global/NavHeader'
import RhinoDepositView from '@/components/AddMoney/views/RhinoDeposit.view'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { TRANSACTIONS } from '@/constants/query.consts'
import { PEANUT_WALLET_CHAIN, PEANUT_WALLET_TOKEN } from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { formatGateUsd, gatePaymentLeft, usdLeft, type KycGate } from '@/features/paperwork-verification/kycGate'
import { usePaymentRecorder } from '@/features/payments/shared/hooks/usePaymentRecorder'
import { usePendingChargeSend } from '@/features/payments/shared/hooks/usePendingChargeSend'
import { unlockOrderState, type PendingChargeSend } from '@/features/payments/shared/utils/pending-charge-send'
import { useWallet } from '@/hooks/wallet/useWallet'
import { chargesApi } from '@/services/charges'
import { holdUnlockPayment, releaseUnlockPayment } from '@/services/unlock-payment'
import { rhinoApi } from '@/services/rhino'
import type { RhinoChainType, TRequestChargeResponse } from '@/services/services.types'
import { clearConfetti } from '@/utils/confetti'
import { notifyHaptic } from '@/utils/haptics'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'
import { resolveSettledTxHash } from '@/utils/settled-tx-hash.utils'

const SETTLE_POLL_MS = 3_000
const GATE_TOLERANCE_USD = 0.25

type GatePaymentHold = { source: 'balance' | 'rhino'; paidUsdAtSend: number; txHash?: string }

const holdKey = (chargeId: string) => `kyc-gate-paid:${chargeId}`
const readHold = (chargeId: string): GatePaymentHold | null => {
    try {
        if (typeof window === 'undefined') return null
        const raw = readStoredValue(holdKey(chargeId)) ?? readStoredValue(holdKey(chargeId), 'sessionStorage')
        if (!raw) return null
        if (raw === '1') return { source: 'balance', paidUsdAtSend: 0 }
        const parsed = JSON.parse(raw) as Partial<GatePaymentHold>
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
const writeHold = (chargeId: string, hold: GatePaymentHold | null) => {
    const key = holdKey(chargeId)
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
const deviceHoldKey = (chargeId: string) => `kyc-gate-device-hold:${chargeId}`
const deviceHolds = new Map<string, string>()
const readDeviceHold = (chargeId: string): string | null => {
    try {
        return window.localStorage.getItem(deviceHoldKey(chargeId)) ?? deviceHolds.get(chargeId) ?? null
    } catch {
        return deviceHolds.get(chargeId) ?? null
    }
}
const writeDeviceHold = (chargeId: string, holdId: string | null) => {
    // A successful write belongs to storage. Another tab can remove it.
    deviceHolds.delete(chargeId)
    try {
        if (holdId) window.localStorage.setItem(deviceHoldKey(chargeId), holdId)
        else window.localStorage.removeItem(deviceHoldKey(chargeId))
    } catch {
        if (holdId) deviceHolds.set(chargeId, holdId)
    }
}

function freshChargeProgress(charge: TRequestChargeResponse | undefined, fallbackObligationUsd: number) {
    const parsedObligation = charge?.tokenAmount != null ? Number(charge.tokenAmount) : NaN
    const obligationUsd =
        Number.isFinite(parsedObligation) && parsedObligation > 0 ? parsedObligation : fallbackObligationUsd
    const status = charge?.status
    const parsedSettled =
        (status === 'COMPLETED' || status === 'PROCESSING') && charge?.settledAmount != null
            ? Number(charge.settledAmount)
            : 0
    const settledUsd =
        Number.isFinite(parsedSettled) && parsedSettled > 0
            ? Math.floor(Math.round(parsedSettled * 1e6) / 1e4) / 100
            : 0
    const threshold = Math.max(0, Math.round((obligationUsd - GATE_TOLERANCE_USD) * 100) / 100)
    const isFullyPaid = status === 'COMPLETED' && settledUsd >= threshold
    const isShortSettled = status === 'COMPLETED' && settledUsd > 0 && !isFullyPaid
    const outstandingUsd = isFullyPaid ? 0 : Math.max(0, Math.round((obligationUsd - settledUsd) * 100) / 100)
    const isProcessing = status === 'PROCESSING'
    const isTerminalUnpayable = status === 'CANCELLED' || status === 'FAILED'
    return {
        status,
        obligationUsd,
        settledUsd,
        outstandingUsd,
        isFullyPaid,
        isShortSettled,
        isProcessing,
        isTerminalUnpayable,
    }
}

/**
 * The payment arm's checkout: "Pay $10 to Peanut", two ways on one screen.
 * Outstanding amount, short-settlement state, and eligibility are computed strictly from the fresh charge
 * fetched on this mount (never from cached /users/me paidUsd). Before sendMoney the API gives this device the
 * payment and says what is left, so two devices never both pay; while held/settling, both the charge and /users/me
 * are polled so PROCESSING -> COMPLETED-short becomes payable without reopening.
 */
export function KycGateCheckout({
    gate,
    chargeId,
    spendableUsd,
    onBack,
    onPaid,
}: {
    gate: KycGate
    /** the one charge the API made for this person, payable to Peanut's own account */
    chargeId: string
    /** the spendable balance in dollars; undefined while it loads */
    spendableUsd: number | undefined
    onBack: () => void
    /** refreshes /users/me so the API confirms settlement and opens "Account unlocked" */
    onPaid: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate.checkout')
    const queryClient = useQueryClient()
    const mountStartedAt = useRef(Date.now())
    const [chainType, setChainType] = useState<RhinoChainType>('EVM')
    const [isPayingBalance, setIsPayingBalance] = useState(false)
    const [hold, setHold] = useState<GatePaymentHold | null>(() => readHold(chargeId))
    const [rhinoInFlight, setRhinoInFlight] = useState(false)
    const [unsupported, setUnsupported] = useState(false)
    const [externalId, setExternalId] = useState<string | null>(null)
    const [addressEngaged, setAddressEngaged] = useState(false)
    const sawRhinoOpenRef = useRef(false)
    const openedTrackedRef = useRef(false)
    const qrShownKeyRef = useRef<string | null>(null)
    const externalSubmittedTrackedRef = useRef(false)
    const [payError, setPayError] = useState<string | null>(null)
    const { address, sendMoney } = useWallet()
    const { user } = useAuth()
    const userId = user?.user?.userId
    const recordedHash = useRef<string | undefined>(undefined)
    const { recordPayment } = usePaymentRecorder()
    // the parent passes a new function on every render: an effect that depended on it would read the account in a loop
    const onPaidRef = useRef(onPaid)
    onPaidRef.current = onPaid

    useEffect(() => {
        clearConfetti()
    }, [])

    const persistHold = useCallback(
        (next: GatePaymentHold | null) => {
            writeHold(chargeId, next)
            setHold(next)
        },
        [chargeId]
    )

    // Always fetch fresh charge status + settledAmount on this mount so we never act on stale cached state.
    const {
        data: charge,
        dataUpdatedAt: chargeUpdatedAt,
        isFetching: isChargeFetching,
        isError: isChargeError,
        refetch: refetchCharge,
    } = useQuery({
        queryKey: ['kyc-gate-charge', chargeId],
        queryFn: () => chargesApi.get(chargeId),
        staleTime: 0,
        refetchOnMount: 'always',
    })

    const hasFreshCharge = chargeUpdatedAt >= mountStartedAt.current && !isChargeError && !!charge
    const freshCharge = hasFreshCharge ? charge : undefined
    // until the charge is read, what the gate says is left: never the full price after a part of it arrived
    const progress = freshChargeProgress(freshCharge, freshCharge ? gate.requiredUsd : gatePaymentLeft(gate))

    // While the API says money is on its way, a closed charge is not an answer yet: wait for the one that is.
    const isTerminalUnpayable =
        (progress.isTerminalUnpayable && gate.paymentStatus !== 'PROCESSING') ||
        (!hasFreshCharge && (gate.paymentStatus === 'CANCELLED' || gate.paymentStatus === 'FAILED'))

    // Release a hold on a short-settled charge ONLY once the fresh charge's settledUsd rises past paidUsdAtSend.
    const holdSupersededByNewShort =
        hold?.source === 'rhino' &&
        hasFreshCharge &&
        progress.isShortSettled &&
        progress.settledUsd > hold.paidUsdAtSend
    useEffect(() => {
        if (holdSupersededByNewShort) {
            sawRhinoOpenRef.current = false
            persistHold(null)
        }
    }, [holdSupersededByNewShort, persistHold])

    const activeHold = hold !== null && !holdSupersededByNewShort
    const isWaitingForUnlock = hasFreshCharge && progress.isFullyPaid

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
        (err: { showError: boolean; errorMessage: string }) => {
            // Only proof of no send returns an unlock payment to the error view.
            persistHold(null)
            if (err.showError && err.errorMessage) setPayError(err.errorMessage)
        },
        [persistHold]
    )

    const pendingSend = usePendingChargeSend({
        intent: `kyc-gate:${chargeId}`,
        walletAddress: address && isAddress(address) ? address : undefined,
        readOrder,
        recordPayment: recordFoundPayment,
        canResume: !isTerminalUnpayable,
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
        if (!booked || isPayingBalance || pendingSend.isRecovering) return
        clearPendingSend()
        persistHold(null)
    }, [booked, clearPendingSend, persistHold, isPayingBalance, pendingSend.isRecovering])

    // Nothing of this device is on its way, so another one may pay. After a reload too: the marker says what was sent.
    const { isPending: isSendPending } = pendingSend
    useEffect(() => {
        // The pending marker is keyed by user, so it is invisible until auth loads.
        if (!userId || isPayingBalance || isSendPending || hold?.source === 'balance') return
        const holdId = readDeviceHold(chargeId)
        if (!holdId || readStoredValue(holdKey(chargeId))) return
        releaseUnlockPayment(holdId).then(
            () => {
                // a tap in the meantime has a hold of its own
                if (readDeviceHold(chargeId) === holdId) writeDeviceHold(chargeId, null)
                onPaidRef.current()
            },
            // kept: the next payment from this device, or the next visit, gives it back
            () => undefined
        )
    }, [userId, chargeId, isPayingBalance, isSendPending, hold?.source])

    // The API knows of money on its way before the charge does: a transfer Rhino has seen, or a top-up not booked yet.
    const ownAddress = !!userId && freshCharge?.externalHold === true
    const gateProcessing =
        gate.paymentStatus === 'PROCESSING' &&
        (progress.status !== 'COMPLETED' || (progress.isShortSettled && progress.settledUsd <= (gate.paidUsd ?? 0)))
    const isSettling =
        !isTerminalUnpayable &&
        (isPayingBalance ||
            activeHold ||
            pendingSend.isPending ||
            (!ownAddress && (progress.isProcessing || gateProcessing)) ||
            isWaitingForUnlock ||
            rhinoInFlight)

    const remainingUsd = progress.outstandingUsd
    const eligibleForPayment = !!userId && hasFreshCharge && !isTerminalUnpayable && !isSettling && remainingUsd > 0
    const supportsHold = freshCharge?.unlockHoldSupported === true && !unsupported
    const canShowRhinoAddress =
        hasFreshCharge &&
        !progress.isTerminalUnpayable &&
        !isWaitingForUnlock &&
        remainingUsd > 0 &&
        (!supportsHold || !!externalId || ownAddress) &&
        (eligibleForPayment || rhinoInFlight || !!ownAddress)
    useEffect(() => {
        if (holdSupersededByNewShort) setExternalId(null)
    }, [holdSupersededByNewShort])
    const chooseExternal = () => setExternalId(crypto.randomUUID())

    const {
        data: depositAddressData,
        isLoading: isDepositAddressLoading,
        isError: isAddressError,
        refetch: refetchAddress,
    } = useQuery({
        queryKey: ['rhino-deposit-address', userId, chargeId, chainType, externalId],
        queryFn: async () => {
            const data = await rhinoApi.createRequestFulfilmentAddress(
                chainType,
                chargeId,
                address,
                externalId ?? undefined
            )
            const reserved = Number(data.amountUsd)
            if (!Number.isFinite(reserved) || reserved <= 0) throw new Error('Missing reserved amount')
            return data
        },
        enabled: canShowRhinoAddress,
        gcTime: 0,
        staleTime: 0,
    })

    // Another device may have paid while this screen was open. Only the reservation prices the address.
    const external = canShowRhinoAddress && !isAddressError ? depositAddressData : undefined
    const reservedUsd = external && Number(external.amountUsd)
    const waitingForAddress = canShowRhinoAddress && !external
    const displayUsd = reservedUsd ?? (remainingUsd > 0 ? remainingUsd : progress.obligationUsd)
    const amount = formatGateUsd(displayUsd)
    const paidAtAddress = reservedUsd ? usdLeft(progress.obligationUsd, reservedUsd) : progress.settledUsd
    const short = reservedUsd ? paidAtAddress > 0 : progress.isShortSettled

    // no address is given while another device pays: read the gate, which then says so
    useEffect(() => {
        if (isAddressError) onPaidRef.current()
    }, [isAddressError])

    const rawRecipient = freshCharge?.requestLink?.recipientAddress
    const recipientAddress: Address | undefined = rawRecipient && isAddress(rawRecipient) ? rawRecipient : undefined
    const covered =
        supportsHold &&
        !ownAddress &&
        !externalId &&
        eligibleForPayment &&
        spendableUsd !== undefined &&
        spendableUsd >= remainingUsd

    // Track checkout open once per mount as soon as the fresh charge + balance eligibility are known.
    useEffect(() => {
        if (openedTrackedRef.current || !hasFreshCharge) return
        if (spendableUsd === undefined && !isTerminalUnpayable) return
        openedTrackedRef.current = true
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CHECKOUT_OPENED, {
            arm: gate.mode ?? 'payment',
            method_available: spendableUsd !== undefined && spendableUsd >= remainingUsd ? 'balance' : 'external',
        })
    }, [hasFreshCharge, spendableUsd, isTerminalUnpayable, gate.mode, remainingUsd])

    // Track each distinct QR shown (initial network + any subsequent network switch).
    useEffect(() => {
        const depositAddr = external?.depositAddress
        if (!canShowRhinoAddress || !depositAddr || isDepositAddressLoading || isSettling) return
        const key = `${chainType}:${depositAddr}`
        if (qrShownKeyRef.current === key) return
        qrShownKeyRef.current = key
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_QR_SHOWN)
    }, [canShowRhinoAddress, external?.depositAddress, isDepositAddressLoading, isSettling, chainType])

    const handleChainTypeChange = useCallback(
        (next: RhinoChainType) => {
            if (external?.holdId) setExternalId(external.holdId)
            setChainType(next)
            posthog.capture(ANALYTICS_EVENTS.KYC_GATE_NETWORK_SELECTED, { network: next })
        },
        [external?.holdId]
    )

    const handleAddressCopy = useCallback(() => {
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_ADDRESS_COPIED, {
            network: external?.chainType ?? chainType,
            arm: gate.mode ?? 'payment',
        })
    }, [chainType, external?.chainType, gate.mode])

    // While held/settling, poll BOTH the fresh charge and /users/me so PROCESSING -> COMPLETED-short becomes
    // payable without reopening and full settlement transitions to "Account unlocked".
    useEffect(() => {
        if (!isSettling) return
        const timer = setInterval(() => {
            void refetchCharge()
            onPaid()
        }, SETTLE_POLL_MS)
        return () => clearInterval(timer)
    }, [isSettling, refetchCharge, onPaid])

    const handlePayFromBalance = async () => {
        if (
            !covered ||
            isSettling ||
            addressEngaged ||
            isChargeFetching ||
            !eligibleForPayment ||
            !address ||
            !isAddress(address)
        )
            return
        // Another tab may have broadcast since this button rendered.
        if (readStoredValue(holdKey(chargeId)) || !pendingSend.claim()) return
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_PAY_FROM_BALANCE_TAPPED)
        setIsPayingBalance(true)
        setPayError(null)
        try {
            if (!recipientAddress) {
                setPayError(t('loadFailed'))
                return
            }
            const leftOver = readDeviceHold(chargeId)
            if (leftOver) await releaseUnlockPayment(leftOver)
            // saved before it is asked for: also a hold whose answer is lost can be given back
            const holdId = crypto.randomUUID()
            writeDeviceHold(chargeId, holdId)
            const held = await holdUnlockPayment(chargeId, holdId)
            if (held === 'unsupported' || !held) {
                writeDeviceHold(chargeId, null)
                if (held === 'unsupported') setUnsupported(true)
                // another payment is on its way, or the price arrived: show what the API knows
                void refetchCharge()
                onPaid()
                return
            }
            const paidAtStart = usdLeft(progress.obligationUsd, Number(held.amountUsd))

            pendingSend.begin(chargeId, undefined, paidAtStart)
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
            const { hash, source } = resolveSettledTxHash(txResult, 'kyc-gate-payment')
            posthog.capture(ANALYTICS_EVENTS.KYC_GATE_PAYMENT_SUBMITTED)
            if (source === 'userOpHash') {
                persistHold({ source: 'balance', paidUsdAtSend: paidAtStart })
                setIsPayingBalance(false)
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
            queryClient.invalidateQueries({ queryKey: ['kyc-gate-charge', chargeId] })
            queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
            queryClient.invalidateQueries({ queryKey: ['balance'] })
            onPaid()
            setIsPayingBalance(false)
            await pendingSend.recover()
        } catch (err) {
            // After sendMoney may have broadcast/mined, never re-enable Pay: reconcile the same charge instead.
            if (pendingSend.mayHaveSent(err)) {
                setIsPayingBalance(false)
                await pendingSend.recover()
                return
            }
            pendingSend.clear()
            persistHold(null)
            setPayError(t('payFailed'))
        } finally {
            pendingSend.release()
            setIsPayingBalance(false)
        }
    }

    const handleAddressEngaged = useCallback(() => {
        setAddressEngaged(true)
    }, [])

    const handleExternalPaid = () => {
        if (short && !sawRhinoOpenRef.current) return
        if (!externalSubmittedTrackedRef.current) {
            externalSubmittedTrackedRef.current = true
            posthog.capture(ANALYTICS_EVENTS.KYC_GATE_PAYMENT_SUBMITTED)
        }
        sawRhinoOpenRef.current = false
        setRhinoInFlight(false)
        setAddressEngaged(false)
        persistHold({ source: 'rhino', paidUsdAtSend: paidAtAddress })
        onPaid()
    }

    const handleRhinoStatusChange = useCallback(
        (status: string, isStatusRead?: boolean) => {
            if (status === 'failed') {
                sawRhinoOpenRef.current = false
                setRhinoInFlight(false)
                setAddressEngaged(false)
                if (hold?.source === 'rhino') persistHold(null)
                return
            }
            if (status === 'not_started') {
                setRhinoInFlight(false)
                if (isStatusRead) setAddressEngaged(false)
                return
            }
            if (status === 'completed') {
                // Ignore stale 'completed' while shortDeposit is active unless a fresh open Rhino status was seen this mount.
                if (short && !sawRhinoOpenRef.current) return
                sawRhinoOpenRef.current = false
                setRhinoInFlight(false)
                setAddressEngaged(false)
                persistHold({ source: 'rhino', paidUsdAtSend: paidAtAddress })
                onPaid()
                return
            }
            // Track only pre-completion states in rhinoInFlight; useCryptoDepositPolling maps `accepted`/`pending` to `loading`.
            const preCompletion =
                status === 'loading' || status === 'accepted' || status === 'pending' || status === 'processing'
            if (preCompletion) {
                if (!externalSubmittedTrackedRef.current) {
                    externalSubmittedTrackedRef.current = true
                    posthog.capture(ANALYTICS_EVENTS.KYC_GATE_PAYMENT_SUBMITTED)
                }
                sawRhinoOpenRef.current = true
                setRhinoInFlight(true)
                setAddressEngaged(false)
                persistHold({ source: 'rhino', paidUsdAtSend: paidAtAddress })
            }
        },
        [hold?.source, short, paidAtAddress, persistHold, onPaid]
    )

    if (isTerminalUnpayable) {
        return (
            <div className="flex min-h-[inherit] flex-col gap-4 px-4 pt-4 pb-6" data-testid="kyc-gate-checkout">
                <NavHeader title={t('title', { amount })} onPrev={onBack} />
                <div data-testid="kyc-gate-terminal-error">
                    <Callout priority="error">{t('terminalFailed')}</Callout>
                </div>
            </div>
        )
    }

    if (isChargeError && !hasFreshCharge) {
        return (
            <div className="flex min-h-[inherit] flex-col gap-4 px-4 pt-4 pb-6" data-testid="kyc-gate-checkout">
                <NavHeader title={t('title', { amount })} onPrev={onBack} />
                <div className="flex flex-col gap-4" data-testid="kyc-gate-charge-error">
                    <Callout priority="error">{t('loadFailed')}</Callout>
                    <Button variant="primary" className="w-full" onClick={() => void refetchCharge()}>
                        {t('retry')}
                    </Button>
                </div>
            </div>
        )
    }

    const shortDeposit =
        hasFreshCharge && short && !waitingForAddress
            ? { received: String(paidAtAddress), asked: String(progress.obligationUsd) }
            : undefined

    // Do not set isConfirming on RhinoDepositView solely for rhinoInFlight: RhinoDepositView already renders its
    // own DepositProcessingScreen for status==='loading' while keeping polling active and showing failed state.
    const rhinoConfirming = isSettling && !rhinoInFlight

    // When spendable balance covers the gate amount, lead with Pay from balance above the external QR.
    const leadingBalanceCard =
        covered && !isSettling ? (
            <Card position="solo" className="flex w-full flex-col gap-2 p-4" data-testid="kyc-gate-balance-top">
                {payError && <Callout priority="error">{payError}</Callout>}
                <Button
                    variant="primary"
                    className="w-full"
                    loading={isPayingBalance || isChargeFetching}
                    disabled={
                        isSettling || addressEngaged || isChargeFetching || !eligibleForPayment || !recipientAddress
                    }
                    onClick={handlePayFromBalance}
                    data-testid="kyc-gate-pay-balance"
                >
                    {t('fromBalance', { amount })}
                </Button>
                {spendableUsd !== undefined && (
                    <p className="text-center text-body-xs text-foreground-secondary">
                        {t('balance', { balance: formatGateUsd(Math.floor(spendableUsd * 100) / 100) })}
                    </p>
                )}
            </Card>
        ) : null

    return (
        // px-4 pt-4 restores edge inset stripped on /verify
        <div className="flex min-h-[inherit] flex-col px-4 pt-4 pb-6" data-testid="kyc-gate-checkout">
            {isAddressError && !isSettling && (
                <div className="pb-4">
                    <Callout priority="error">
                        <div className="flex items-center justify-between gap-2">
                            <span>{t('loadFailed')}</span>
                            <Button variant="secondary" size="small" onClick={() => void refetchAddress()}>
                                {t('retry')}
                            </Button>
                        </div>
                    </Callout>
                </div>
            )}
            <RhinoDepositView
                chargeId={chargeId}
                headerTitle={waitingForAddress ? t('payee') : t('title', { amount })}
                chainType={external?.chainType ?? chainType}
                setChainType={handleChainTypeChange}
                depositAddressData={external}
                isDepositAddressDataLoading={isDepositAddressLoading || !hasFreshCharge}
                isConfirming={rhinoConfirming}
                canLeaveWhileConfirming={!isPayingBalance}
                processingTitle={t('processingTitle')}
                processingDescription=""
                hideDepositLimits
                topSlot={
                    <>
                        {leadingBalanceCard}
                        {eligibleForPayment && supportsHold && !externalId && !ownAddress && (
                            <Button variant="secondary" className="w-full" onClick={chooseExternal}>
                                {t('showAddress')}
                            </Button>
                        )}
                    </>
                }
                shortDeposit={shortDeposit}
                onDone={shortDeposit ? onBack : undefined}
                onSuccess={handleExternalPaid}
                onStatusChange={handleRhinoStatusChange}
                readStatusNow
                onAddressEngaged={handleAddressEngaged}
                onAddressCopy={handleAddressCopy}
                onBack={onBack}
                showUserCard={!waitingForAddress}
                amount={waitingForAddress ? undefined : displayUsd}
                amountWarning={waitingForAddress ? undefined : t('sendAtLeast', { amount })}
                amountNote={null}
                identifier={t('payee')}
                payeeTitle={t('payee')}
            />
            {/* the processing screen shows it; this only says it to a screen reader */}
            {isSettling && (
                <span role="status" className="sr-only" data-testid="kyc-gate-confirming">
                    {t('confirming')}
                </span>
            )}
        </div>
    )
}
