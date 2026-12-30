'use client'

import posthog from 'posthog-js'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import Card from '@/components/Global/Card'
import NavHeader from '@/components/Global/NavHeader'
import RhinoDepositView from '@/components/AddMoney/views/RhinoDeposit.view'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { formatGateUsd, gatePaymentLeft, usdLeft, type KycGate } from '@/features/paperwork-verification/kycGate'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { PayFromBalance } from '@/features/payments/shared/components/PayFromBalance'
import { useBalanceChargePayment } from '@/features/payments/shared/hooks/useBalanceChargePayment'
import { useWallet } from '@/hooks/wallet/useWallet'
import { rhinoApi } from '@/services/rhino'
import type { RhinoChainType } from '@/services/services.types'
import { clearConfetti } from '@/utils/confetti'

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
    const tCommon = useTranslations('common')
    const modals = useModalsContextOptional()
    const [chainType, setChainType] = useState<RhinoChainType>('EVM')
    const [rhinoInFlight, setRhinoInFlight] = useState(false)
    const [externalId, setExternalId] = useState<string | null>(null)
    const [addressEngaged, setAddressEngaged] = useState(false)
    const sawRhinoOpenRef = useRef(false)
    const openedTrackedRef = useRef(false)
    const qrShownKeyRef = useRef<string | null>(null)
    const externalSubmittedTrackedRef = useRef(false)
    const { address } = useWallet()

    const onPaidRef = useRef(onPaid)
    onPaidRef.current = onPaid
    useEffect(() => {
        clearConfetti()
    }, [])

    const {
        hasFreshCharge,
        userId,
        isChargeError,
        isChargeFetching,
        refetchCharge,
        progress,
        isTerminalUnpayable,
        isSettling,
        isWaitingForUnlock,
        isPaying: isPayingBalance,
        isPayable: eligibleForPayment,
        supportsHold,
        ownAddress,
        unresolved,
        hasRecipient,
        payError,
        pay,
        hold,
        holdSupersededByNewShort,
        persistHold,
    } = useBalanceChargePayment({
        scope: 'kyc-gate',
        chargeId,
        requiredUsd: gate.requiredUsd,
        leftUsd: gatePaymentLeft(gate),
        apiStatus: gate.paymentStatus,
        apiPaidUsd: gate.paidUsd,
        externalInFlight: rhinoInFlight,
        errors: { loadFailed: t('loadFailed'), payFailed: t('payFailed') },
        onPaid,
        onPayTapped: () => posthog.capture(ANALYTICS_EVENTS.KYC_GATE_PAY_FROM_BALANCE_TAPPED),
        onSubmitted: () => posthog.capture(ANALYTICS_EVENTS.KYC_GATE_PAYMENT_SUBMITTED),
    })
    useEffect(() => {
        if (holdSupersededByNewShort) sawRhinoOpenRef.current = false
    }, [holdSupersededByNewShort])

    const remainingUsd = progress.outstandingUsd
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

    const handlePayFromBalance = () => {
        if (covered && !addressEngaged && hasRecipient) void pay()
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
                <PayFromBalance
                    label={t('fromBalance', { amount })}
                    spendableUsd={spendableUsd}
                    error={payError}
                    loading={isPayingBalance || isChargeFetching}
                    disabled={isSettling || addressEngaged || isChargeFetching || !eligibleForPayment || !hasRecipient}
                    onPay={handlePayFromBalance}
                    testId="kyc-gate-pay-balance"
                />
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
            {unresolved && modals && (
                <Button variant="secondary" className="w-full" onClick={() => modals.setIsSupportModalOpen(true)}>
                    {tCommon('contactSupport')}
                </Button>
            )}
            {/* the processing screen shows it; this only says it to a screen reader */}
            {isSettling && (
                <span role="status" className="sr-only" data-testid="kyc-gate-confirming">
                    {t('confirming')}
                </span>
            )}
        </div>
    )
}
