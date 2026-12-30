'use client'

import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Icon } from '@/components/Global/Icons/Icon'
import { getCurrencyFlagUrl } from '@/constants/countryCurrencyMapping'
import type { SupportedExchangeCurrency } from '@/constants/exchange-currencies.consts'
import { formatAmountNumber, formatBankAmount, formatFiatRate } from '@/utils/currency'
import { formatDepositFee, formatFeePercent } from '@/utils/fee-percent'
import type { FxBulkRateEntry, FxFeeSchedule } from '@/utils/fx.utils'
import {
    convertCurrencyAmount,
    getActiveFlatFeeForCurrency,
    formatMoneyFee,
    getMonthlyFreeUsd,
    getPctFee,
    getSmallPayout,
    payoutFeesInTotal,
    parseLocaleAmount,
    type RatesDirection,
    usdPayoutFees,
} from './rates-fees.utils'
import { RatesCurrencyPicker } from './RatesCurrencyPicker'

interface RateConverterCardProps {
    currency: SupportedExchangeCurrency
    direction: RatesDirection
    amountInput: string
    onAmountChange: (value: string) => void
    onSwapDirection: () => void
    rateEntry: FxBulkRateEntry | undefined
    rateLoading: boolean
    feeSchedule: FxFeeSchedule
    userCountryCode?: string | null
    onSelectCurrency: (currency: SupportedExchangeCurrency) => void
    ctaLabel: string
    ctaDisabled: boolean
    onCtaClick: () => void
}

export function RateConverterCard({
    currency,
    direction,
    amountInput,
    onAmountChange,
    onSwapDirection,
    rateEntry,
    rateLoading,
    feeSchedule,
    userCountryCode,
    onSelectCurrency,
    ctaLabel,
    ctaDisabled,
    onCtaClick,
}: RateConverterCardProps) {
    const t = useTranslations('exchangeRate')
    const tCommon = useTranslations('common')
    const tWithdraw = useTranslations('withdraw.bank')
    const locale = useLocale()
    const isAdd = direction === 'add'
    const isUsd = currency === 'USD'
    const isUsdWithdrawal = isUsd && !isAdd

    const usdFlag = getCurrencyFlagUrl('USD')

    const activeRate = isUsd ? 1 : isAdd ? rateEntry?.buyRate : rateEntry?.sellRate

    const parsedAmount = parseLocaleAmount(amountInput, locale)
    const monthlyFreeUsd = getMonthlyFreeUsd(feeSchedule, currency, direction)
    const flatFee = getActiveFlatFeeForCurrency(feeSchedule, currency, direction, userCountryCode)
    // inside the free month a dollar withdrawal pays only what the wire itself costs
    const activeFlatFee =
        monthlyFreeUsd > 0 && parsedAmount <= monthlyFreeUsd && flatFee?.railHint !== 'wire' ? null : flatFee
    const usdFees = usdPayoutFees(feeSchedule, locale)
    // Deduct mandatory local-rail flat fees (e.g. BR resident Avenia Pix R$ 0.75) on both
    // deposit and withdrawal estimates, but never deduct optional USD Wire ($20) from the default ACH estimate.
    const flatFeeLocal =
        activeFlatFee && activeFlatFee.currency === currency && activeFlatFee.railHint !== 'wire'
            ? activeFlatFee.amount
            : 0
    // Peanut's percentage comes off the amount typed: euros coming in, dollars going out
    const pctFee = getPctFee(feeSchedule, currency, direction)
    const smallPayout = getSmallPayout(feeSchedule, currency, direction)
    const payoutFees = payoutFeesInTotal(parsedAmount, {
        pctFee: isUsdWithdrawal ? (pctFee ?? 0) : 0,
        monthlyFreeUsd,
        flatFeeUsd: isUsdWithdrawal ? flatFeeLocal : 0,
        small: smallPayout,
    })
    const pctFeeLocal = !pctFee ? 0 : isUsdWithdrawal ? (payoutFees?.pctUsd ?? 0) : parsedAmount * pctFee

    const convertedAmount =
        activeRate && activeRate > 0 && payoutFees
            ? convertCurrencyAmount({
                  // the part of a small withdrawal is in dollars, before the rate
                  amount: parsedAmount - payoutFees.smallUsd,
                  rate: activeRate,
                  direction,
                  flatFeeLocal: flatFeeLocal + pctFeeLocal,
              })
            : null

    const formattedOutput =
        convertedAmount !== null ? formatAmountNumber(convertedAmount, 2, 2, locale) : rateLoading ? '…' : '—'

    const formatFlatFeeValue = () => {
        if (!activeFlatFee) return null
        if (activeFlatFee.currency === 'BRL') {
            return `R$ ${formatAmountNumber(activeFlatFee.amount, 2, 2, locale)}`
        }
        if (activeFlatFee.currency === 'EUR') {
            return `€${formatAmountNumber(activeFlatFee.amount, 2, 2, locale)}`
        }
        return `$${formatAmountNumber(activeFlatFee.amount, 2, 2, locale)}`
    }

    // the one USD fee row: same day and wire are picked later, so their price is one tap away
    const usdFeeInfo = isUsdWithdrawal && (
        <>
            {[
                [t('fees.rows.usdToBank'), usdFees.ach],
                [tWithdraw('speedSameDayTitle'), usdFees.sameDayExtra],
                [tWithdraw('speedWireTab'), usdFees.wireExtra],
            ].map(
                ([label, fee], index) =>
                    fee && (
                        <span key={label} className="flex justify-between gap-6">
                            {/* the two extras come on top of the first price */}
                            <span className={index > 0 ? 'pl-4' : undefined}>{label} </span>
                            <span>{fee}</span>
                        </span>
                    )
            )}
            {pctFee !== null && monthlyFreeUsd > 0 && (
                <span className="mt-1 block">
                    {t('fees.notes.usdFreeMonthly', {
                        free: formatMoneyFee(String(monthlyFreeUsd), '$', locale),
                        percent: formatFeePercent(pctFee * 100),
                    })}
                </span>
            )}
        </>
    )

    // the side that shows `currency` (the sent side when adding, the received side
    // when withdrawing) is the picker; the balance side is always USD
    const currencyPicker = (
        <RatesCurrencyPicker
            currency={currency}
            userCountryCode={userCountryCode}
            onSelectCurrency={onSelectCurrency}
        />
    )
    const usdChip = (
        <span className="inline-flex shrink-0 items-center gap-2 text-label-l text-foreground-primary">
            {usdFlag && (
                <Image src={usdFlag} alt="" width={20} height={20} className="size-5 rounded-full object-cover" />
            )}
            USD
        </span>
    )

    return (
        <Card className="flex flex-col gap-3 p-4">
            {/* From input */}
            <div className="flex flex-col gap-1">
                <label htmlFor="rates-amount-input" className="text-body-s text-foreground-secondary">
                    {isAdd ? t('converter.sendFromBank') : t('converter.sendFromPeanut')}
                </label>
                <Card className="flex min-h-12 flex-row items-center justify-between gap-2 px-3 focus-within:outline-[3px] focus-within:outline-action-focus">
                    <input
                        id="rates-amount-input"
                        type="text"
                        inputMode="decimal"
                        value={amountInput}
                        onChange={(event) => onAmountChange(event.target.value)}
                        aria-label={t('converter.amountAria')}
                        className="w-full min-w-0 bg-transparent text-body-m-semibold text-foreground-primary outline-none"
                    />
                    {isAdd ? currencyPicker : usdChip}
                </Card>
            </div>

            {/* Bilateral 1-tap swap */}
            <div className="flex justify-center">
                <button
                    type="button"
                    onClick={onSwapDirection}
                    aria-label={t('widget.swapCurrencies')}
                    data-testid="rates-swap-direction"
                    className="relative flex size-10 items-center justify-center rounded-full border border-border-default bg-background-default text-foreground-primary transition-colors duration-instant after:absolute after:-inset-0.5 hover:bg-action-primary focus-visible:outline-[3px] focus-visible:outline-action-focus active:bg-action-primary-press"
                >
                    <Icon name="arrow-exchange" size={20} className="rotate-90" />
                </button>
            </div>

            {/* To output */}
            <div className="flex flex-col gap-1">
                <span className="text-body-s text-foreground-secondary">
                    {isAdd ? t('converter.receiveInPeanut') : t('converter.receiveInBank')}
                </span>
                <div className="flex min-h-12 items-center justify-between gap-2 rounded-sm border border-border-default bg-background-page px-3">
                    <span
                        data-testid="rates-converted-output"
                        className="min-w-0 flex-1 truncate text-body-m-semibold text-foreground-primary"
                    >
                        {formattedOutput}
                    </span>
                    {isAdd ? usdChip : currencyPicker}
                </div>
            </div>

            <span
                data-testid="rates-hero-rate"
                className="inline-flex items-center self-center rounded-full bg-background-disabled px-3 py-1 text-label-m text-foreground-primary"
            >
                {isUsd
                    ? '1 USD = 1 USD'
                    : activeRate
                      ? `1 USD = ${formatFiatRate(activeRate, locale)} ${currency}`
                      : rateLoading
                        ? '…'
                        : t('widget.rateUnavailable')}
            </span>

            {(pctFee !== null || isUsdWithdrawal) && (
                <div className="border-t border-dashed border-border-default">
                    <DataRow
                        label={tCommon('peanutFee')}
                        value={
                            pctFee === null
                                ? // the free month waives the flat part too
                                  monthlyFreeUsd > 0 && parsedAmount <= monthlyFreeUsd
                                    ? formatBankAmount(0, currency)
                                    : usdFees.ach
                                : monthlyFreeUsd > 0
                                  ? formatBankAmount(pctFeeLocal, currency)
                                  : isUsdWithdrawal && parsedAmount > 0
                                    ? `${formatFeePercent(pctFee * 100)} (${formatBankAmount(pctFeeLocal, currency)})`
                                    : formatDepositFee(parsedAmount, currency, pctFee)
                        }
                        moreInfoText={usdFeeInfo || undefined}
                    />
                </div>
            )}

            {smallPayout && payoutFees && payoutFees.smallUsd > 0 && (
                <div className="border-t border-dashed border-border-default">
                    <DataRow
                        label={t('fees.rows.smallPayout', {
                            amount: formatMoneyFee(String(smallPayout.belowUsd), '$', locale),
                        })}
                        value={`+${formatBankAmount(payoutFees.smallUsd, 'USD')}`}
                    />
                </div>
            )}

            {/* Fee row renders ONLY when a non-zero flat/provider fee comes off the estimate */}
            {flatFeeLocal > 0 && !(isUsdWithdrawal && pctFee === null) && (
                <div className="border-t border-dashed border-border-default">
                    <DataRow
                        label={
                            activeFlatFee?.payer === 'provider' ? t('converter.providerFee') : t('converter.flatFee')
                        }
                        value={formatFlatFeeValue()}
                    />
                </div>
            )}

            <Button
                variant="primary"
                shadowSize="4"
                className="w-full"
                disabled={ctaDisabled}
                onClick={onCtaClick}
                data-testid="widget-cta"
            >
                {ctaLabel}
            </Button>
        </Card>
    )
}
