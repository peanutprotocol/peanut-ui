'use client'

import NavHeader from '@/components/Global/NavHeader'
import BackendErrorScreen from '@/components/Global/BackendErrorScreen'
import { useReturnTo } from '@/hooks/useSafeBack'
import PaymentSuccessView from '@/features/payments/shared/components/PaymentSuccessView'
import { PaymentConfirmingView } from '@/features/payments/shared/components/PaymentConfirmingView'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { KycReverificationPendingModal } from '@/components/Kyc/KycReverificationPendingModal'
import { InitiateKycModal } from '@/components/Kyc/InitiateKycModal'
import ProvideEmailStep from '@/components/Kyc/ProvideEmailStep'
import { useGateActions } from '@/hooks/useGateActions'
import { resolveKycModalVariant, getGateUserMessage, getGateReasonCode } from '@/utils/capability-gate'
import { getCountryFromPath } from '@/utils/bridge.utils'
import { resolveBridgeTosActionKey } from '@/utils/bridge-tos.utils'
import { useBankRegionIntent } from '@/hooks/useBankRegionIntent'
import { shortenStringLong } from '@/utils/general.utils'
import { useTranslations } from 'next-intl'
import { useBridgeOfframpFlow } from '@/features/withdraw/useBridgeOfframpFlow'
import { WithdrawBankReviewView } from '@/features/withdraw/views/WithdrawBankReviewView'
import RateGateScreen from '@/components/Global/RateUnavailable/RateGateScreen'
import { payoutAmounts } from '@/features/withdraw/bank-amount'
import { formatBankAmount } from '@/utils/currency'
import { useBridgeProviderId } from '@/hooks/useBridgeProviderId'
import { providerForRegionIntent } from '@/utils/regions.utils'
import { formatUnits } from 'viem'
import { useWallet } from '@/hooks/wallet/useWallet'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { estimatedTargetUsd } from '@/features/add-money/drawer/addMoneyDrawerPlan'
import { BRIDGE_OFFRAMP_MIN_USD, spendableBalanceOffer } from '@/features/withdraw/amount-validation'
import { useBalanceOffer } from '@/features/withdraw/useBalanceOffer'

/**
 * Bridge bank-withdraw review page. Steps live in the URL
 * (`?step=review|success`); the amount arrives as `?amount=` (or the typed
 * bank amount as `?destinationAmount=`) from the shared amount step; the
 * account comes from the /withdraw-scoped flow context.
 * Logic: useBridgeOfframpFlow. NOTE: scripts/native-build.js copies this file
 * to `(mobile-ui)/withdraw/_withdraw-bank.tsx` — keep every import `@/`-based.
 */
export default function BridgeBankWithdrawView() {
    const tNav = useTranslations('navigation')
    const t = useTranslations('withdraw')
    // rewinds to home past every entry the flow pushed; a replace kept the
    // earlier entries, so back from home re-entered the flow
    const leaveToHome = useReturnTo('/home')
    const flow = useBridgeOfframpFlow()
    const bankRegionIntent = useBankRegionIntent()
    const providerId = useBridgeProviderId()

    const {
        step,
        amountToWithdraw,
        bankAccount,
        country,
        countryFromPath,
        fromSendFlow,
        gate,
        capabilities,
        nextActions,
        sumsubFlow,
        pendingModal,
        bankAmount,
    } = flow
    const gateActions = useGateActions(sumsubFlow)
    const verifyEntry = { intent: bankRegionIntent(countryFromPath), targetCountry: getCountryFromPath(country)?.id }

    // A short balance adds the gap in place (TASK-25467), against the live balance as on Send. A bank amount
    // typed in its currency leaves today's USD estimate, so it asks for that plus 1%. The account rides back
    // by id (`?account=`) from a page the drawer opens; the amount is already in the URL.
    const { availableSpendableBalance, isSpendableBalanceReady, isSpendableBalanceSettled } = useWallet()
    const liveSpendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const amountUsd = Number(amountToWithdraw) || 0
    const addMoney = useAddMoneyAction({
        place: 'withdraw_bank',
        targetUsd: bankAmount ? estimatedTargetUsd(amountUsd) : amountUsd,
        spendableUsd: liveSpendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: `bridge:${bankAccount?.id ?? ''}:${bankAmount ? `${bankAmount.destinationAmount}${bankAmount.currency}` : amountToWithdraw}`,
        urlState: { account: bankAccount?.id },
    })

    // "Withdraw $<balance>" offers the balance the gate and the submit check read (the displayed total), never
    // the live one: mid-refetch they differ, and the offer must pass the gate. Never more than the amount asked.
    const spendableOfferUsd =
        flow.spendableBalance === undefined
            ? undefined
            : Math.min(Number(formatUnits(flow.spendableBalance, PEANUT_WALLET_TOKEN_DECIMALS)), amountUsd)
    const balanceOfferUsd = spendableBalanceOffer(spendableOfferUsd, BRIDGE_OFFRAMP_MIN_USD)
    const balanceOffer = useBalanceOffer({
        currency: flow.payout?.currency ?? null,
        balanceUsd: flow.balanceErrorMessage ? balanceOfferUsd : undefined,
        speed: flow.usdSpeed?.selected,
    })

    if (flow.savedAccountReadFailed) return <BackendErrorScreen reason="fetch_error" />
    if (!bankAccount || !flow.payout) {
        return null
    }

    // the success screen shows what executed, never the still-editable URL (Chip round 8)
    const executedPayout = flow.executedPayout ?? flow.payout
    const successAmounts = flow.executedAmountUsd ? payoutAmounts(flow.executedAmountUsd, executedPayout) : null
    // a dollar payout with a fee has two dollar figures: the second one says which it is
    const isFeeInDollars =
        executedPayout.currency.toLowerCase() === 'usd' &&
        !!executedPayout.amount &&
        Number(executedPayout.amount) !== Number(flow.executedAmountUsd)
    const totalLine = isFeeInDollars
        ? `${t('bank.total')}: ${formatBankAmount(flow.executedAmountUsd ?? '', 'USD')}`
        : undefined

    // An unknown deposit stays on the confirming screen with Pay off. A recovered
    // receipt can still show the payout status after a reload lost the quote.
    if (flow.isPaymentStatusUnknown) {
        return (
            <PaymentConfirmingView
                headerTitle={fromSendFlow ? tNav('send') : tNav('withdraw')}
                // the funds left on-chain: the transfer-processing copy, with its 30-minute support line
                {...(flow.sentTxHash
                    ? { title: t('bank.transferProcessing'), description: t('bank.confirmPending') }
                    : {})}
            />
        )
    }

    if (step === 'review' && bankAmount && !bankAmount.quote && !flow.isLoading) {
        return (
            <RateGateScreen
                title={fromSendFlow ? tNav('send') : tNav('withdraw')}
                onBack={flow.onBack}
                isLoading={!bankAmount.quoteFailed}
                onRetry={() => void bankAmount.refetchQuote()}
            />
        )
    }

    return (
        <div className="flex min-h-inherit w-full flex-col justify-start gap-8 self-start">
            <NavHeader
                title={fromSendFlow ? tNav('send') : tNav('withdraw')}
                icon={step === 'success' ? 'cancel' : undefined}
                onPrev={() => {
                    if (step === 'success') {
                        // the flow provider is /withdraw-scoped — navigation IS the reset
                        leaveToHome()
                    } else {
                        flow.onBack()
                    }
                }}
            />

            {step === 'review' && (
                <WithdrawBankReviewView
                    bankAccount={bankAccount}
                    amount={amountToWithdraw}
                    payout={flow.payout}
                    convertedFeeUsd={flow.convertedFeeUsd}
                    isRateLoading={flow.isRateLoading}
                    fromSendFlow={fromSendFlow}
                    verificationDeadline={flow.advisoryDeadline}
                    isLoading={flow.isLoading}
                    isSubmitReady={flow.isSubmitReady}
                    error={flow.error}
                    isFeeChange={flow.isFeeChange}
                    balanceErrorMessage={flow.balanceErrorMessage}
                    isOnlyFeeShort={flow.isOnlyFeeShort}
                    limitsValidation={flow.limitsValidation}
                    referenceSpec={flow.referenceSpec}
                    payoutNoteKey={flow.payoutNoteKey}
                    payoutDefaultReferenceNoteKey={flow.payoutDefaultReferenceNoteKey}
                    reference={flow.reference}
                    referenceProblem={flow.referenceProblem}
                    onReferenceChange={flow.setReference}
                    onSubmit={flow.handleCreateAndInitiateOfframp}
                    onRetryQuote={flow.retryQuote}
                    onChangeAmount={flow.onChangeAmount}
                    onAddBankAccountAgain={flow.onAddBankAccountAgain}
                    usdSpeed={flow.usdSpeed}
                    providerId={providerId}
                    addMoney={addMoney}
                    spendBalanceUsd={balanceOffer ? balanceOfferUsd : undefined}
                    spendBalanceBankGets={balanceOffer?.bankGets}
                    onSpendBalance={(usd) => flow.setAmountUsd(usd.toFixed(2))}
                />
            )}

            {step === 'success' && (
                <PaymentSuccessView
                    isWithdrawFlow
                    bankIntentId={flow.bankIntentId}
                    receiptStatus={flow.payoutCompleted ? 'completed' : 'processing'}
                    isFromSendFlow={fromSendFlow}
                    currencyAmount={successAmounts?.headline}
                    secondaryAmount={successAmounts ? (successAmounts.secondary ?? totalLine) : undefined}
                    message={bankAccount ? shortenStringLong(bankAccount.identifier.toUpperCase()) : ''}
                    points={flow.executedAmountUsd ? flow.pointsData?.estimatedPoints : undefined}
                    providerId={providerId}
                />
            )}

            <BridgeTosStep
                visible={flow.showBridgeTos}
                country={verifyEntry.targetCountry}
                actionKey={resolveBridgeTosActionKey({
                    capabilities,
                    nextActions,
                    currency: flow.payout.currency,
                    country: verifyEntry.targetCountry,
                })}
                onComplete={() => {
                    flow.hideTos()
                    flow.resumeAfterTos()
                }}
                onSkip={flow.hideTos}
            />

            <InitiateKycModal
                source="withdraw_bank"
                providerId={
                    providerForRegionIntent(bankRegionIntent(countryFromPath)) === 'bridge' ? providerId : undefined
                }
                cooldownActive={!!flow.sumsubFlow.errorCooldown}
                visible={flow.showKycModal}
                onClose={() => {
                    // dismiss = abandon: clear the uplift latch so a later
                    // unrelated KYC success can't mis-fire eea_uplift_completed.
                    flow.setShowKycModal(false)
                    flow.resetUpliftFunnel()
                }}
                onVerify={() => gateActions.verify(gate, { provider: 'BRIDGE', ...verifyEntry })}
                verifyEntry={verifyEntry}
                onContactSupport={() => {
                    flow.setShowKycModal(false)
                    flow.resetUpliftFunnel()
                    gateActions.contactSupport(gate)
                }}
                isLoading={sumsubFlow.isLoading}
                error={sumsubFlow.error}
                variant={resolveKycModalVariant(gate)}
                providerMessage={getGateUserMessage(gate)}
                reasonCode={getGateReasonCode(gate)}
                nextAction={gate.kind === 'fixable-rejection' ? gate.nextAction : undefined}
                nextActions={nextActions}
                pendingSince={gate.kind === 'waiting-on-provider' ? gate.pendingSince : undefined}
            />
            <ProvideEmailStep
                visible={flow.showProvideEmail}
                onComplete={() => flow.setShowProvideEmail(false)}
                onSkip={() => flow.setShowProvideEmail(false)}
            />
            <KycReverificationPendingModal
                isOpen={pendingModal.isOpen}
                onClose={pendingModal.close}
                message={pendingModal.message}
                onContactSupport={pendingModal.onContactSupport}
            />
            <SumsubKycModals
                flow={flow.sumsubFlow}
                onCooldownClose={() => {
                    flow.setShowKycModal(false)
                    flow.resetUpliftFunnel()
                }}
            />
        </div>
    )
}
