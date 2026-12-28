'use client'

import { useEffect, useRef } from 'react'
import { Button } from '@/components/0_Bruddle/Button'
import { Field } from '@/components/0_Bruddle/Field'
import { Callout } from '@/components/0_Bruddle/Callout'
import NavHeader from '@/components/Global/NavHeader'
import AmountInput from '@/components/Global/AmountInput'
import RateUnavailable from '@/components/Global/RateUnavailable'
import { useCurrency } from '@/hooks/useCurrency'
import Loading from '@/components/Global/Loading'
import LimitsWarningCard from '@/features/limits/components/LimitsWarningCard'
import OverLimitButton from '@/features/limits/components/OverLimitButton'
import { getLimitsWarningCardProps, overLimitAction, type LimitCurrency } from '@/features/limits/utils'
import type { LimitValidationResult } from '@/features/limits/hooks/useLimitsValidation'
import { useTranslations } from 'next-intl'
import { scrollClearOfBottomNav } from '@/utils/bottom-nav-clearance.utils'

type ICurrency = ReturnType<typeof useCurrency>

type LimitsValidationWithUser = LimitValidationResult & { isMantecaUser?: boolean }

interface InputAmountStepProps {
    onSubmit: () => void
    isLoading: boolean
    tokenAmount: string
    setTokenAmount: ((value: string) => void) | React.Dispatch<React.SetStateAction<string>>
    // flow-level failure (API/provider/sumsub) — renders in the Callout
    error: string | null
    // client-side amount validation — renders as the field's own error under the input
    validationError?: string | null
    setCurrencyAmount?: (amount: string | undefined) => void
    currencyData?: ICurrency
    setCurrentDenomination?: (denomination: string) => void
    initialDenomination?: string
    setDisplayedAmount?: (value: string) => void
    limitsValidation?: LimitsValidationWithUser
    // required - must be provided by caller based on the payment flow's currency (ARS, BRL, USD)
    limitsCurrency: LimitCurrency
    onBack: () => void
    // optional warning banner rendered at the top of the step (e.g. PIX-under-maintenance)
    maintenanceBanner?: React.ReactNode
    // who provides the deposit, one line under the continue button (TASK-23295)
    providerFinePrint?: React.ReactNode
    // the rate and fee rows a provider states for this amount, above the continue button
    details?: React.ReactNode
    // the amount on screen is still being quoted: its conversion loads, never an older amount's figure
    conversionPending?: boolean
    // a dynamic Pix code carries the amount, so the "must match" helper does not apply
    amountFixedByCode?: boolean
    // replaces "Continue" where the next step is worth naming
    submitLabel?: string
    // opens the in-app limit-increase drawer from LimitsWarningCard when eligible
    onIncreaseLimits?: () => void
    // optional CTA button on the flow-level error Callout (e.g. open limit-increase drawer on MANTECA_FUND_ORIGIN_REQUIRED)
    flowErrorAction?: { label: string; onClick: () => void }
}

const InputAmountStep = ({
    tokenAmount,
    setTokenAmount,
    onSubmit,
    isLoading,
    error,
    validationError,
    currencyData,
    setCurrencyAmount,
    setCurrentDenomination,
    initialDenomination,
    setDisplayedAmount,
    limitsValidation,
    limitsCurrency,
    onBack,
    maintenanceBanner,
    providerFinePrint,
    details,
    conversionPending,
    amountFixedByCode = false,
    submitLabel,
    onIncreaseLimits,
    flowErrorAction,
}: InputAmountStepProps) => {
    const t = useTranslations('addMoney')
    const tCommon = useTranslations('common')

    // The flow error renders under Continue. On a short phone (320×568) it lands half behind the
    // bottom nav right after the tap, so the person sees no reason why nothing happened (TASK-25084).
    const flowError = error && !limitsValidation?.isBlocking ? error : null
    const flowErrorRef = useRef<HTMLDivElement>(null)
    useEffect(() => {
        if (flowError) scrollClearOfBottomNav(flowErrorRef.current)
    }, [flowError])

    // The rate fetch can hold this screen for tens of seconds on a slow mobile
    // network. Keep the header mounted so "back" always works instead of the
    // page reading as frozen (#1848).
    if (currencyData?.isLoading) {
        // dev keeps the header mounted so back always works during the load
        return (
            <div className="flex min-h-inherit flex-col justify-start gap-8">
                <NavHeader title={t('title')} onPrev={onBack} />
                <Loading variant="mascot" />
            </div>
        )
    }

    // FX fetch failed (e.g. provider outage): price is null but not loading.
    // Without this guard, `currencyData.price!.buy` below derefs null and
    // crashes the whole render (PEANUT-UI-PS7). Surface an error and block
    // submission instead — a wrong/absent rate must never reach onramp create.
    const rateUnavailable = !!currencyData?.isError

    const limitsCardProps = limitsValidation
        ? getLimitsWarningCardProps({
              validation: limitsValidation,
              flowType: 'onramp',
              currency: limitsCurrency,
          })
        : null
    // over the limit the primary button is the way on, so the card drops its own link
    const overLimit = overLimitAction(limitsCardProps, !!onIncreaseLimits)

    return (
        <div className="flex min-h-inherit flex-col justify-start gap-8">
            <NavHeader title={t('title')} onPrev={onBack} />
            <div className="my-auto flex flex-grow flex-col justify-center gap-4 md:my-0">
                {maintenanceBanner}
                <div className="text-label-l">{t('howMuchToAdd')}</div>

                {/* only show the field error if limits blocking card is not displayed (warnings can coexist) */}
                {/* with no rate there is no amount to show: the field would fall back to $0.00 in USD,
                    a zero in the wrong currency, so the retry below stands alone */}
                {!rateUnavailable && (
                    <Field
                        helper={amountFixedByCode ? undefined : t('mustMatchBankTransfer')}
                        error={!limitsValidation?.isBlocking ? validationError : undefined}
                        errorTestId="error-alert"
                    >
                        <AmountInput
                            initialAmount={tokenAmount}
                            initialDenomination={initialDenomination}
                            setPrimaryAmount={(value) => setCurrencyAmount?.(value)}
                            setSecondaryAmount={setTokenAmount}
                            setDisplayedAmount={setDisplayedAmount}
                            secondaryDenomination={{ symbol: 'USD', price: 1, decimals: 2 }}
                            primaryDenomination={
                                currencyData?.price && currencyData.symbol
                                    ? {
                                          symbol: currencyData.symbol,
                                          price: currencyData.price.buy,
                                          decimals: 2,
                                      }
                                    : undefined
                            }
                            setCurrentDenomination={setCurrentDenomination}
                            conversionPending={conversionPending}
                            hideBalance
                        />
                    </Field>
                )}

                {/* limits warning/error card */}
                {limitsCardProps && (
                    <LimitsWarningCard
                        {...limitsCardProps}
                        showSupportLink={!overLimit && limitsCardProps.showSupportLink}
                        onIncreaseLimits={overLimit ? undefined : onIncreaseLimits}
                    />
                )}

                {!rateUnavailable && details}

                {overLimit ? (
                    <OverLimitButton action={overLimit} onIncreaseLimits={onIncreaseLimits} />
                ) : (
                    <Button
                        variant="primary"
                        shadowSize="4"
                        data-testid="deposit-amount-continue"
                        onClick={onSubmit}
                        // a flow error (a failed request) leaves Continue enabled: tapping it again is the retry
                        disabled={
                            !!validationError ||
                            isLoading ||
                            !parseFloat(tokenAmount) ||
                            limitsValidation?.isBlocking ||
                            rateUnavailable
                        }
                        className="w-full"
                        loading={isLoading}
                    >
                        {submitLabel ?? tCommon('continue')}
                    </Button>
                )}
                {/* fine print sits under the CTA, never between the amount and the button */}
                {providerFinePrint}
                {/* hidden while the limits card blocks (flowError); warnings can coexist */}
                {flowError && (
                    <div ref={flowErrorRef}>
                        <Callout
                            priority="error"
                            data-testid="error-alert"
                            ctas={flowErrorAction ? [flowErrorAction] : undefined}
                        >
                            {flowError}
                        </Callout>
                    </div>
                )}
                {/* not gated on `error`/limits like the alert above: the retry is the only
                    way to clear the rate block that disables Continue (dev #2843) */}
                {rateUnavailable && <RateUnavailable onRetry={() => currencyData?.refetch()} />}
            </div>
        </div>
    )
}

export default InputAmountStep
