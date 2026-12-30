'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/0_Bruddle/Button'
import { Field } from '@/components/0_Bruddle/Field'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Callout } from '@/components/0_Bruddle/Callout'
import AddMoneyBankDetails from '@/components/AddMoney/components/AddMoneyBankDetails'
import { OnrampConfirmationModal } from '@/components/AddMoney/components/OnrampConfirmationModal'
import AmountInput from '@/components/Global/AmountInput'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import RateUnavailable from '@/components/Global/RateUnavailable'
import { AttentionSlot } from '@/features/attention/AttentionSlot'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { InitiateKycModal } from '@/components/Kyc/InitiateKycModal'
import { KycReverificationPendingModal } from '@/components/Kyc/KycReverificationPendingModal'
import ProvideEmailStep from '@/components/Kyc/ProvideEmailStep'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import LimitsWarningCard from '@/features/limits/components/LimitsWarningCard'
import { shouldShowAmountError } from '@/features/limits/amount-error-gating'
import { getLimitsWarningCardProps } from '@/features/limits/utils'
import { currencyToAccountType, getCurrencyConfig, getCurrencySymbol } from '@/utils/bridge.utils'
import { formatDepositFee } from '@/utils/fee-percent'
import { useOnrampQuote } from '@/hooks/useOnrampQuote'
import {
    resolveKycModalVariant,
    getGateUserMessage,
    getGateReasonCode,
    isDepositStepReady,
} from '@/utils/capability-gate'
import { useBridgeBankFlow } from '../useBridgeBankFlow'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import { useAcceptedBridgeTosKeys } from '@/hooks/useBridgeTosAccepted'
import { resolveBridgeTosActionKey } from '@/utils/bridge-tos.utils'
import { getBankRegionIntent, providerForRegionIntent } from '@/utils/regions.utils'

// The Bridge SEPA bank deposit page. Only mounted for non-Manteca countries — the
// AddMoneyBankPage wrapper bounces BR/AR away before this ever renders, so none of
// its data hooks / URL-state effects run for a Manteca deep link.
export function BridgeBankOnrampView() {
    const {
        urlState,
        capabilities,
        nextActions,
        user,
        selectedCountry,
        onBack,
        t,
        tCommon,
        gate,
        sumsubFlow,
        handleVerify,
        handleContactSupport,
        verifyEntry,
        pendingModal,
        advisoryDeadline,
        showBridgeTos,
        hideTos,
        resetUpliftFunnel,
        rawTokenAmount,
        handleTokenAmountChange,
        peanutWalletBalance,
        minimumAmount,
        validationError,
        limitsValidation,
        isNonEuroSepa,
        isUK,
        localCurrency,
        isRateLoading,
        isRateError,
        refetchRate,
        error,
        isCreatingOnramp,
        handleAmountContinue,
        showWarningModal,
        handleWarningConfirm,
        handleWarningCancel,
        showKycModal,
        setShowKycModal,
        showProvideEmail,
        setShowProvideEmail,
        onrampData,
    } = useBridgeBankFlow()
    const bridgeProviderId = useBridgeProviderId()
    // What the person saw when the tap opened the terms. After signing, `quoteRead`
    // turns true once the quote was read again, and the deposit starts only if
    // nothing moved.
    const [resume, setResume] = useState<{
        amount: string
        fee: number
        rate: number
        acceptedKey?: string
        quoteRead: boolean
    } | null>(null)
    const [tapBeforeTos, setTapBeforeTos] = useState<{ amount: string; fee: number; rate: number } | null>(null)
    const [isRateMoved, setIsRateMoved] = useState(false)
    const acceptedKeys = useAcceptedBridgeTosKeys(user?.user?.userId)
    const [signedTerms, setSignedTerms] = useState<string | undefined>(undefined)
    // Peanut's fee on this currency, from the same quote the API charges with;
    // 0 everywhere but EUR, and on EUR while the fee is off. EUR waits for the
    // quote: without it the fee line cannot show, and the transfer would carry
    // a fee the user never saw.
    const {
        peanutFee,
        netRate,
        isLoading: isFeeQuoteLoading,
        isError: isFeeQuoteError,
        refetch: refetchFeeQuote,
    } = useOnrampQuote({
        accountType: currencyToAccountType(localCurrency),
        enabled: localCurrency !== 'USD',
    })
    const feeQuotePending = localCurrency === 'EUR' && (isFeeQuoteLoading || isFeeQuoteError)
    // the destination's intent; a residence no bank onboards gets the bank-unavailable screen, which names no provider
    const kycProviderId =
        providerForRegionIntent(getBankRegionIntent(selectedCountry)) === 'bridge' ? bridgeProviderId : undefined

    const tosActionKey = selectedCountry
        ? resolveBridgeTosActionKey({ capabilities, nextActions, currency: localCurrency, country: selectedCountry.id })
        : undefined
    const amountBlocked =
        !parseFloat(rawTokenAmount) ||
        parseFloat(rawTokenAmount) < minimumAmount ||
        error.showError ||
        !!validationError ||
        isCreatingOnramp ||
        limitsValidation.isBlocking ||
        // Without a rate the limit check can't run.
        (localCurrency !== 'USD' && (isRateLoading || isRateError)) ||
        feeQuotePending

    useEffect(() => {
        if (!resume?.quoteRead) return
        setResume(null)
        // The account can still list the signed terms while Bridge updates it.
        const sameTerms = gate.kind === 'accept-tos' && resume.acceptedKey && resume.acceptedKey === tosActionKey
        if (gate.kind !== 'ready' && !sameTerms) return
        const rateMoved = resume.rate !== netRate
        // the screen shows the new values, and the next tap agrees to them
        setIsRateMoved(rateMoved)
        if (amountBlocked || rateMoved || resume.amount !== rawTokenAmount || resume.fee !== peanutFee) return
        void handleWarningConfirm()
    }, [resume]) // eslint-disable-line react-hooks/exhaustive-deps -- decides once, on the render after the quote read

    // Show loading while user is being fetched and no step in URL yet
    if (!urlState.step && user === null) {
        return <Loading variant="mascot" />
    }

    if (!selectedCountry) {
        return (
            <div className="space-y-8 self-start">
                <NavHeader title={tCommon('notFound')} onPrev={onBack} />
                <EmptyState
                    title={tCommon('countryNotFound')}
                    description={tCommon('tryDifferentCountry')}
                    icon="search"
                />
            </div>
        )
    }

    // Still determining initial step
    if (!urlState.step) {
        return <Loading variant="mascot" />
    }

    // A persisted step is not evidence of anything until the gate answers —
    // see isDepositStepReady.
    if (!isDepositStepReady(urlState.step, gate.kind)) {
        return <Loading variant="mascot" />
    }

    if (urlState.step === 'showDetails') {
        // Show loading while useEffect redirects if data is missing
        if (!onrampData?.transferId) {
            return <Loading variant="mascot" />
        }
        // Settled screen: the deposit is already created. Leave the flow the way the
        // input step does, not back to `inputAmount` (which would let the user start a
        // second deposit).
        return <AddMoneyBankDetails onBack={onBack} />
    }

    if (urlState.step === 'verify') {
        return (
            <>
                {/* The verify CTA starts the Sumsub run, so its host has to be
                    mounted in THIS branch — the inputAmount branch below is not
                    rendered here, and without this the button was a dead end. */}
                <SumsubKycModals flow={sumsubFlow} onCooldownClose={onBack} />
                <InitiateKycModal
                    cooldownActive={!!sumsubFlow.errorCooldown}
                    visible
                    presentation="page"
                    // Reached from Add money, so it keeps that title; the same
                    // unlock opened from Accounts and payments is a drawer there.
                    navTitle={t('title')}
                    onBack={onBack}
                    onClose={onBack}
                    onVerify={handleVerify}
                    onContactSupport={handleContactSupport}
                    isLoading={sumsubFlow.isLoading}
                    error={sumsubFlow.error}
                    variant={resolveKycModalVariant(gate)}
                    providerMessage={getGateUserMessage(gate)}
                    reasonCode={getGateReasonCode(gate)}
                    nextAction={gate.kind === 'fixable-rejection' ? gate.nextAction : undefined}
                    nextActions={nextActions}
                    pendingSince={gate.kind === 'waiting-on-provider' ? gate.pendingSince : undefined}
                    providerId={kycProviderId}
                    verifyEntry={verifyEntry}
                />
            </>
        )
    }

    if (urlState.step === 'inputAmount') {
        const continueDisabled = amountBlocked || !!resume

        const handleContinue = () => {
            if (gate.kind === 'accept-tos') {
                // A new tap confirms the updated values without asking for the same signature again.
                if (tosActionKey && signedTerms === tosActionKey && acceptedKeys.has(tosActionKey)) {
                    void handleWarningConfirm()
                    return
                }
                setTapBeforeTos({ amount: rawTokenAmount, fee: peanutFee, rate: netRate })
            }
            handleAmountContinue()
        }

        const resumeAfterTos = async (acceptedKey: string | undefined) => {
            hideTos()
            // kept through a failed attempt, so a retry does not ask for the same signature
            setSignedTerms(acceptedKey)
            if (!tapBeforeTos) return
            setTapBeforeTos(null)
            const pending = { ...tapBeforeTos, acceptedKey, quoteRead: false }
            setResume(pending)
            // USD has no quote to read; a failed read shows as isFeeQuoteError or a rate of 0
            if (localCurrency !== 'USD') await refetchFeeQuote()
            setResume({ ...pending, quoteRead: true })
        }

        // the card is the only thing that can replace the amount message, so the
        // message rule reads the same props the card is rendered from
        const limitsCardProps = getLimitsWarningCardProps({
            validation: limitsValidation,
            flowType: 'onramp',
            currency: 'USD',
        })

        return (
            <PageStack>
                <NavHeader title={t('title')} onPrev={onBack} />
                <PageStack.Center className="gap-4 md:my-0">
                    <div className="text-label-l">{t('howMuchToAdd')}</div>
                    {/* the field error yields to the limits card only when that card renders */}
                    <Field
                        error={
                            shouldShowAmountError({
                                showError: !!validationError,
                                showsLimitsCard: !!limitsCardProps,
                                limitsBlocking: limitsValidation.isBlocking,
                            })
                                ? validationError
                                : undefined
                        }
                    >
                        <AmountInput
                            initialAmount={rawTokenAmount}
                            setPrimaryAmount={handleTokenAmountChange}
                            walletBalance={peanutWalletBalance}
                            primaryDenomination={
                                selectedCountry
                                    ? {
                                          symbol: getCurrencySymbol(
                                              getCurrencyConfig(selectedCountry.id, 'onramp').currency
                                          ),
                                          price: 1,
                                          decimals: 2,
                                      }
                                    : undefined
                            }
                            hideBalance
                        />
                    </Field>

                    {/* the fee, before the user commits to an amount */}
                    {peanutFee > 0 && (
                        <p className="text-body-s text-foreground-secondary" data-testid="onramp-deposit-fee">
                            {parseFloat(rawTokenAmount) > 0
                                ? t('eurDepositFeeAmount', {
                                      fee: formatDepositFee(parseFloat(rawTokenAmount), localCurrency, peanutFee),
                                  })
                                : t('eurDepositFee', { percent: formatDepositFee(null, localCurrency, peanutFee) })}
                        </p>
                    )}

                    {isRateMoved && netRate > 0 && (
                        <p className="text-body-s text-foreground-secondary" data-testid="onramp-new-rate">
                            {`1 ${localCurrency} = ${netRate.toFixed(4)} USD`}
                        </p>
                    )}

                    {/* limits warning/error card */}
                    {limitsCardProps && <LimitsWarningCard {...limitsCardProps} />}

                    {/* Warning for non-EUR SEPA countries (not UK — UK uses Faster Payments with GBP) */}
                    {!limitsValidation.isBlocking && isNonEuroSepa && !isUK && (
                        <Callout priority="info" title={t('eurAccountsOnlyTitle')}>
                            {t('eurAccountsOnlyDescription')}
                        </Callout>
                    )}
                    <AttentionSlot id="bank-transfer" context={{ advisoryDeadline: advisoryDeadline ?? null }} />
                    <Button
                        variant="primary"
                        shadowSize="4"
                        onClick={handleContinue}
                        disabled={continueDisabled}
                        className="w-full"
                        loading={
                            isCreatingOnramp ||
                            !!resume ||
                            (localCurrency !== 'USD' && isRateLoading) ||
                            (localCurrency === 'EUR' && isFeeQuoteLoading)
                        }
                    >
                        {tCommon('continue')}
                    </Button>
                    {shouldShowAmountError({
                        showError: error.showError && !!error.errorMessage,
                        showsLimitsCard: !!limitsCardProps,
                        limitsBlocking: limitsValidation.isBlocking,
                    }) && <Callout priority="error">{error.errorMessage}</Callout>}
                    {localCurrency !== 'USD' && isRateError && <RateUnavailable onRetry={refetchRate} />}
                    {localCurrency === 'EUR' && !isRateError && isFeeQuoteError && (
                        <RateUnavailable onRetry={refetchFeeQuote} />
                    )}
                </PageStack.Center>

                <OnrampConfirmationModal
                    visible={showWarningModal}
                    onClose={handleWarningCancel}
                    onConfirm={handleWarningConfirm}
                />

                <InitiateKycModal
                    cooldownActive={!!sumsubFlow.errorCooldown}
                    visible={showKycModal}
                    onClose={() => {
                        // dismiss = abandon: clear the uplift latch so a later
                        // unrelated KYC success can't mis-fire eea_uplift_completed.
                        setShowKycModal(false)
                        resetUpliftFunnel()
                    }}
                    onVerify={handleVerify}
                    onContactSupport={() => {
                        setShowKycModal(false)
                        resetUpliftFunnel()
                        handleContactSupport()
                    }}
                    isLoading={sumsubFlow.isLoading}
                    error={sumsubFlow.error}
                    variant={resolveKycModalVariant(gate)}
                    providerMessage={getGateUserMessage(gate)}
                    reasonCode={getGateReasonCode(gate)}
                    nextAction={gate.kind === 'fixable-rejection' ? gate.nextAction : undefined}
                    nextActions={nextActions}
                    pendingSince={gate.kind === 'waiting-on-provider' ? gate.pendingSince : undefined}
                    providerId={kycProviderId}
                    verifyEntry={verifyEntry}
                />

                <KycReverificationPendingModal
                    isOpen={pendingModal.isOpen}
                    onClose={pendingModal.close}
                    message={pendingModal.message}
                    onContactSupport={pendingModal.onContactSupport}
                />

                <SumsubKycModals
                    flow={sumsubFlow}
                    onCooldownClose={() => {
                        setShowKycModal(false)
                        resetUpliftFunnel()
                    }}
                />

                <ProvideEmailStep
                    visible={showProvideEmail}
                    onComplete={() => setShowProvideEmail(false)}
                    onSkip={() => setShowProvideEmail(false)}
                />

                <BridgeTosStep
                    visible={showBridgeTos}
                    country={selectedCountry?.id}
                    actionKey={tosActionKey}
                    onComplete={resumeAfterTos}
                    onSkip={hideTos}
                />
            </PageStack>
        )
    }

    return null
}
