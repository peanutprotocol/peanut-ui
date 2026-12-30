'use client'

import { formatFiniteDisplay } from '@/utils/currency'
import { useState } from 'react'

import { useTranslations } from 'next-intl'
import { formatUnits } from 'viem'
import { loadingStateKey } from '@/i18n/app/loading-states'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import ActionModal from '@/components/Global/ActionModal'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import CooldownErrorText from '@/components/Global/RainCooldown/CooldownErrorText'
import RateUnavailable from '@/components/Global/RateUnavailable'
import NavHeader from '@/components/Global/NavHeader'
import { SumsubKycWrapper } from '@/components/Kyc/SumsubKycWrapper'
import { KycControlFlowProvider } from '@/features/paperwork-verification/analytics'
import { useSumsubActionFlow } from '@/hooks/useSumsubActionFlow'
import { initiateIncreaseLimits } from '@/app/actions/increase-limits'
import { useLimits } from '@/hooks/useLimits'
import { useLimitsValidation } from '@/features/limits/hooks/useLimitsValidation'
import { useMantecaLimitIncrease } from '@/hooks/useMantecaLimitIncrease'
import { useVerificationDrawer } from '@/features/verification/verificationDrawerParams'
import LimitsWarningCard from '@/features/limits/components/LimitsWarningCard'
import OverLimitButton from '@/features/limits/components/OverLimitButton'
import { getLimitsWarningCardProps, isBrUserEligibleForLimitIncrease, overLimitAction } from '@/features/limits/utils'
import { isPeriodLimitConstraint } from '@/features/limits/providerLimits'
import { useCardMarkupRate } from '@/hooks/useCardMarkupRate'
import { useModalsContext } from '@/context/ModalsContext'
import { calculateSavingsInCents, hasCardMarkupComparison } from '@/utils/qr-payment.utils'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { formatBankAmount } from '@/utils/currency'
import { useQrPayFlow } from '../QrPayFlowContext'
import { ASKS_REPEAT } from '../qr-pay-flow.types'
import { pixKeyOwnerDetails } from '@/utils/pix.utils'
import { AmountCard } from '@/features/payments/shared/components/AmountCard'
import { PaymentDetailsCard } from '@/features/payments/shared/components/PaymentDetailsCard'
import { RecipientCard } from '@/features/payments/shared/components/RecipientCard'
import { SaveRecipientCard } from '@/features/payments/shared/components/SaveRecipientCard'

export function QrPayFormView() {
    const t = useAppTranslations('qrPay')
    const tNav = useTranslations('navigation')
    const tLoading = useTranslations('loadingStates')
    const tAdd = useTranslations('addMoney')
    const tCard = useTranslations('card.addMoney')
    const tLimits = useTranslations('limits')
    const {
        qrPayment,
        merchantName,
        merchantTaxId,
        recipientBankName,
        providerFee,
        noFee,
        providerId,
        amountFixed,
        shownRate,
        hideRate,
        conversionPending,
        pixKeyLabel,
        pixKeyOwner,
        isAwaitingPixKeyOwner,
        pixKeySave,
        methodIcon,
        currency,
        currencyAmount,
        amount,
        setAmount,
        usdAmount,
        errorMessage,
        errorInitiatingPayment,
        fundOriginLimitIncrease,
        isBlockingError,
        balanceErrorMessage,
        isShortOfBalance,
        addMoney,
        rateUnavailable,
        retryRate,
        shouldBlockPay,
        isLoading,
        loadingState,
        quoteUpdatedNotice,
        isQuoteRecovering,
        amountInputRevision,
        payQR,
        payAgain,
        paymentLock,
        handleCurrencyAmountChange,
        balance,
    } = useQrPayFlow()
    const tCommon = useTranslations('common')
    // A payment to this payee the provider is still confirming: Pay stops before signing and the
    // payer decides, since both may go through. It asks, never blocks: it may be a second bill.
    const unsettledPayeePayment = paymentLock?.unsettledPayeePayment
    const [isRepeatPromptOpen, setIsRepeatPromptOpen] = useState(false)
    const pay = async () => {
        if ((await payQR()) === ASKS_REPEAT) setIsRepeatPromptOpen(true)
    }
    const { openSupportWithMessage: openSupportForLimits } = useModalsContext()

    // Live card-vs-local-rail markup — same cache entry the success screen's
    // savings message reads, so the two stay in sync. A currency with no card
    // comparison (BRL) sends no request at all.
    const { data: cardMarkup } = useCardMarkupRate(
        hasCardMarkupComparison(currency?.code) ? currency?.code : undefined,
        currency?.price
    )

    // validate payment against user's limits
    // currency comes from payment lock — hook normalizes it internally
    const limitsValidation = useLimitsValidation({
        flowType: 'qr-payment',
        amount: usdAmount,
        localAmount: currencyAmount,
        currency: currency?.code,
        exchangeRate: currency?.price,
    })
    const mantecaGeo = currency?.code === 'ARS' ? 'AR' : currency?.code === 'BRL' ? 'BR' : null
    const inAppLimitIncrease = useMantecaLimitIncrease({
        geo: mantecaGeo,
        enabled: !!mantecaGeo && !limitsValidation.servedByAvenia,
    })
    const { openLimitIncrease } = useVerificationDrawer()

    // BR self-service limit increase flow
    const { mantecaLimits: qrMantecaLimits, refetch: refetchQrLimits } = useLimits()
    // Manteca's limit increase raises Manteca's room only: not for a payment Avenia serves
    // and never route a dual-geo AR+BR user hitting an ARS limit into Brazil's legacy Sumsub flow (R2-F34).
    const isBrQrEligible =
        !limitsValidation.servedByAvenia && isBrUserEligibleForLimitIncrease(qrMantecaLimits, currency?.code)
    const qrLimitIncreaseFlow = useSumsubActionFlow({
        fetchToken: initiateIncreaseLimits,
        onSuccess: refetchQrLimits,
        onNeedsSupport: () => openSupportForLimits('Hi, I would like to increase my payment limits.'),
    })

    const ownerDetails = pixKeyOwner && pixKeyLabel ? pixKeyOwnerDetails(pixKeyLabel, pixKeyOwner.legalIdMasked) : null

    // The LOADING view precedes FORM in the precedence ladder, so currency is
    // always set here — the guard only carries that fact to the type level.
    if (!currency) return null

    // the USD a foreign card would have cost on top, when a live comparison holds for this currency
    const savingsInCents = hasCardMarkupComparison(currency.code)
        ? calculateSavingsInCents(usdAmount, cardMarkup?.rate)
        : 0
    const savings =
        savingsInCents > 0
            ? {
                  usd: formatFiniteDisplay(savingsInCents / 100, 'en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                      useGrouping: false,
                  }),
              }
            : null

    const limitsCardProps = getLimitsWarningCardProps({
        validation: limitsValidation,
        flowType: 'qr-payment',
        currency: limitsValidation.currency,
    })

    const onIncreaseLimits = !isPeriodLimitConstraint(limitsValidation)
        ? undefined
        : isBrQrEligible && limitsValidation.isBlocking
          ? qrLimitIncreaseFlow.handleInitiate
          : inAppLimitIncrease.canRequest && limitsValidation.isMantecaUser && mantecaGeo
            ? () => void openLimitIncrease(mantecaGeo, limitsValidation.isBlocking ? 'cap_block' : 'close_to_limit')
            : undefined
    const increaseLimitsLoading = isBrQrEligible ? qrLimitIncreaseFlow.isLoading : false
    // over the limit the primary button is the way on (Pay would stay disabled), so the card drops its link
    const overLimit = overLimitAction(limitsCardProps, !!onIncreaseLimits)

    // Everything that stops Pay except the amount checks. Add money is offered only when none of these
    // holds, because adding money fixes none of them.
    const payBlocked =
        !!errorInitiatingPayment ||
        isBlockingError ||
        rateUnavailable ||
        !amount ||
        isLoading ||
        // A replacement quote is being obtained — paying now
        // would submit under terms the user has not seen.
        isQuoteRecovering ||
        shouldBlockPay ||
        isAwaitingPixKeyOwner ||
        pixKeySave.blocksPay ||
        !usdAmount ||
        usdAmount === '0.00' ||
        limitsValidation.isBlocking
    // "I've sent the transfer" (TASK-25467): the note and a waiting Pay replace the error and "Add $X"
    const bankSent = isShortOfBalance && !payBlocked ? addMoney.bankSent : undefined

    return (
        <>
            <KycControlFlowProvider value="kyc_provider_request">
                <SumsubKycWrapper
                    visible={qrLimitIncreaseFlow.showWrapper}
                    accessToken={qrLimitIncreaseFlow.accessToken}
                    onClose={qrLimitIncreaseFlow.handleClose}
                    onComplete={qrLimitIncreaseFlow.handleSdkComplete}
                    onRefreshToken={qrLimitIncreaseFlow.refreshToken}
                    isMultiLevel
                />
            </KycControlFlowProvider>
            <PageStack>
                <NavHeader title={tNav('pay')} />

                {/* Payment Content */}
                <PageStack.Center className="gap-4">
                    <RecipientCard
                        lead={t('youArePaying')}
                        icon={methodIcon}
                        name={merchantName ?? ''}
                        maskName={!!pixKeyLabel}
                        pixKey={ownerDetails?.pixKey}
                        taxId={ownerDetails?.taxId ?? merchantTaxId}
                        bankName={recipientBankName}
                    />

                    <SaveRecipientCard save={pixKeySave} />

                    <AmountCard
                        key={amountInputRevision}
                        initialAmount={currencyAmount}
                        setPrimaryAmount={handleCurrencyAmountChange}
                        primaryDenomination={{
                            symbol: currency.symbol,
                            price: currency.price,
                            decimals: 2,
                        }}
                        secondaryDenomination={{
                            symbol: 'USD',
                            price: 1,
                            decimals: 2,
                        }}
                        setSecondaryAmount={setAmount}
                        disabled={!!qrPayment || isLoading || amountFixed}
                        conversionPending={conversionPending}
                        walletBalance={balance ? formatUnits(balance, PEANUT_WALLET_TOKEN_DECIMALS) : undefined}
                        hideBalance
                        // only show balance error if limits blocking card is not displayed (warnings can coexist)
                        error={
                            balanceErrorMessage && !limitsValidation.isBlocking && !bankSent
                                ? balanceErrorMessage
                                : undefined
                        }
                    />

                    {/* Limits Warning/Error Card */}
                    {limitsCardProps && (
                        <LimitsWarningCard
                            {...limitsCardProps}
                            showSupportLink={!overLimit && limitsCardProps.showSupportLink}
                            onIncreaseLimits={overLimit ? undefined : onIncreaseLimits}
                            isIncreaseLimitsLoading={increaseLimitsLoading}
                        />
                    )}

                    <PaymentDetailsCard
                        rate={
                            conversionPending
                                ? null
                                : hideRate
                                  ? undefined
                                  : { price: shownRate ?? currency.price, code: currency.code }
                        }
                        savings={savings}
                        providerFee={providerFee}
                        noFee={noFee}
                        providerId={providerId}
                    />

                    {bankSent && (
                        <Callout priority="info" className="w-full" data-testid="qr-pay-add-money-bank-sent">
                            {bankSent.usd
                                ? tCard('bankSentPending', { amount: formatBankAmount(bankSent.usd, 'USD') })
                                : tCard('bankSentPendingNoAmount')}
                        </Callout>
                    )}

                    {/* the tertiary sits gap-6 under the primary (design.md tertiary CTA) */}
                    <div className="flex flex-col gap-6">
                        {/* The balance is the one thing in the way: adding money in place is the way on, not a
                            disabled Pay. Funding never pays: Pay comes back for a tap. */}
                        {overLimit ? (
                            <OverLimitButton
                                action={overLimit}
                                onIncreaseLimits={onIncreaseLimits}
                                loading={increaseLimitsLoading}
                                failed={isBrQrEligible && !!qrLimitIncreaseFlow.error}
                                submitted={isBrQrEligible && qrLimitIncreaseFlow.isComplete}
                            />
                        ) : isShortOfBalance && !payBlocked && !bankSent ? (
                            <Button
                                variant="primary"
                                icon="arrow-down"
                                onClick={addMoney.open}
                                data-testid="qr-pay-add-money"
                            >
                                {addMoney.gapUsd
                                    ? tAdd('addAmount', { amount: formatBankAmount(addMoney.gapUsd, 'USD') })
                                    : tAdd('title')}
                            </Button>
                        ) : (
                            <Button
                                data-testid="qr-pay-confirm"
                                stationary
                                onClick={pay}
                                shadowSize="4"
                                loading={isLoading || isQuoteRecovering}
                                disabled={payBlocked || !!balanceErrorMessage}
                            >
                                {isLoading ? tLoading(loadingStateKey(loadingState)) : tNav('pay')}
                            </Button>
                        )}
                        {bankSent && (
                            <LinkButton
                                className="self-center"
                                onClick={addMoney.open}
                                data-testid="qr-pay-add-money-another-way"
                            >
                                {tAdd('anotherWay')}
                            </LinkButton>
                        )}
                    </div>
                    {addMoney.drawer}
                    {unsettledPayeePayment && (
                        <ActionModal
                            visible={isRepeatPromptOpen}
                            onClose={() => setIsRepeatPromptOpen(false)}
                            tone="attention"
                            icon="clock"
                            title={t('repeatPayee.title')}
                            description={t('repeatPayee.description', {
                                amount: formatBankAmount(unsettledPayeePayment.amount, unsettledPayeePayment.currency),
                            })}
                            ctas={[
                                {
                                    text: t('repeatPayee.payAgain'),
                                    variant: 'primary',
                                    shadowSize: '4',
                                    stationary: true,
                                    'data-testid': 'qr-pay-repeat-confirm',
                                    onClick: () => {
                                        setIsRepeatPromptOpen(false)
                                        void payAgain()
                                    },
                                },
                            ]}
                            tertiaryCta={{
                                text: tCommon('cancel'),
                                onClick: () => setIsRepeatPromptOpen(false),
                                'data-testid': 'qr-pay-repeat-cancel',
                            }}
                        />
                    )}

                    {/* Neutral controller-rotation notice — the quote moved, the payment did not fail */}
                    {quoteUpdatedNotice && (
                        <Callout priority="info" data-testid="quote-updated-notice">
                            {quoteUpdatedNotice}
                        </Callout>
                    )}

                    {rateUnavailable && <RateUnavailable onRetry={retryRate} />}

                    {/* Error State */}
                    {errorMessage && (
                        <Callout priority="error" data-testid="error-alert">
                            <CooldownErrorText message={errorMessage} />
                        </Callout>
                    )}
                    {fundOriginLimitIncrease?.canRequestLimitIncrease && (
                        <Button
                            variant="secondary"
                            className="w-full"
                            onClick={() =>
                                void openLimitIncrease(fundOriginLimitIncrease.geo ?? mantecaGeo ?? 'AR', 'uif_block')
                            }
                            data-testid="qr-pay-increase-limits-cta"
                        >
                            {tLimits('increase.cta')}
                        </Button>
                    )}
                </PageStack.Center>
            </PageStack>
        </>
    )
}
