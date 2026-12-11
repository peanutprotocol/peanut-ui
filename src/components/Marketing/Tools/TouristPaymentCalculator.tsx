'use client'

import { useState } from 'react'
import Link from 'next/link'
import { parseAsFloat, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { Button } from '@/components/0_Bruddle/Button'
import Card from '@/components/Global/Card'
import { calculateTouristPaymentComparison } from './calculator.utils'

export interface TouristPaymentCalculatorProps {
    countryName: string
    qrNetworkName: string
    localCurrencyCode: 'ARS' | 'BRL'
    localCurrencySymbol: string
    /** Live Peanut QR rate (local currency per 1 USD), or null if live feed temporarily unavailable. */
    liveRate: number | null
    /** Fallback indicative rate used only when live feed is unavailable, clearly labelled. */
    fallbackRate: number
    /** ISO timestamp of the live quote when available. */
    rateTimestamp?: string
    defaultAmountUsd: number
    defaultCardFxFeePct: number
    defaultCardRateGapPct: number
    cardRateGapLabel: string
    cardRateGapHint: string
    /** When true, omits numerical foreign-card comparison and shows Peanut's live QR quote only. */
    hideCardComparison?: boolean
    presets: { label: string; usd: number }[]
    ctaHref: string
    ctaLabel: string
    guideHref: string
    guideLabel: string
    qrPageHref: string
    qrPageLabel: string
}

const MODE_OPTIONS = ['usd', 'local'] as const
const FX_FEE_PRESETS = [0, 1, 2, 3] as const
const RATE_GAP_PRESETS = [0, 3, 5, 10] as const

function formatMoney(value: number, decimals: number): string {
    return value.toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    })
}

export function TouristPaymentCalculator({
    countryName,
    qrNetworkName,
    localCurrencyCode,
    localCurrencySymbol,
    liveRate,
    fallbackRate,
    rateTimestamp,
    defaultAmountUsd,
    defaultCardFxFeePct,
    defaultCardRateGapPct,
    cardRateGapLabel,
    cardRateGapHint,
    hideCardComparison = false,
    presets,
    ctaHref,
    ctaLabel,
    guideHref,
    guideLabel,
    qrPageHref,
    qrPageLabel,
}: TouristPaymentCalculatorProps) {
    const [state, setState] = useQueryStates(
        {
            mode: parseAsStringLiteral(MODE_OPTIONS).withDefault('usd'),
            amount: parseAsFloat.withDefault(defaultAmountUsd),
            cardFee: parseAsFloat.withDefault(defaultCardFxFeePct),
            cardGap: parseAsFloat.withDefault(defaultCardRateGapPct),
            customRate: parseAsFloat.withDefault(fallbackRate),
        },
        { shallow: true }
    )

    const [customRateDraft, setCustomRateDraft] = useState<string | null>(null)
    const activeRate = liveRate ?? state.customRate
    const isLive = liveRate !== null

    const result = calculateTouristPaymentComparison({
        amount: state.amount,
        mode: state.mode,
        peanutRate: activeRate,
        cardFxFeePct: state.cardFee,
        cardRateGapPct: state.cardGap,
    })

    const localDecimals = localCurrencyCode === 'ARS' ? 0 : 2

    return (
        <div className="mx-auto max-w-4xl">
            <Card className="p-6 shadow-md md:p-8">
                <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-border-default pb-4">
                    <div>
                        <p className="text-label-m tracking-wide text-foreground-secondary uppercase">
                            {isLive ? 'Live Peanut QR rate' : 'Custom / indicative rate (live feed unavailable)'}
                        </p>
                        {isLive ? (
                            <p className="text-heading-xs text-foreground-primary">
                                1 USD = {localCurrencySymbol} {formatMoney(activeRate, localDecimals)}{' '}
                                {localCurrencyCode}
                            </p>
                        ) : (
                            <div className="mt-1 flex items-center gap-2">
                                <span className="text-body-s text-foreground-secondary">
                                    1 USD = {localCurrencySymbol}
                                </span>
                                <input
                                    aria-label={`Custom ${localCurrencyCode} per USD rate`}
                                    type="number"
                                    min={0.01}
                                    step={localCurrencyCode === 'ARS' ? 10 : 0.05}
                                    value={
                                        customRateDraft ??
                                        (Number.isFinite(state.customRate) ? String(state.customRate) : '')
                                    }
                                    onChange={(e) => {
                                        const raw = e.target.value
                                        setCustomRateDraft(raw)
                                        const parsed = parseFloat(raw)
                                        if (Number.isFinite(parsed) && parsed > 0) {
                                            setState({ customRate: parsed })
                                        }
                                    }}
                                    onBlur={() => setCustomRateDraft(null)}
                                    className="h-11 w-28 rounded-sm border border-border-default bg-background-page px-3 text-body-m-semibold text-foreground-primary focus-visible:outline-[3px] focus-visible:outline-action-focus"
                                />
                                <span className="text-body-s text-foreground-secondary">{localCurrencyCode}</span>
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() =>
                                setState({
                                    mode: 'usd',
                                    amount:
                                        state.mode === 'local'
                                            ? Math.max(1, Math.round((state.amount / activeRate) * 100) / 100)
                                            : state.amount,
                                })
                            }
                            className={`h-11 rounded-sm border border-border-default px-4 text-label-l transition-colors duration-fast focus-visible:outline-[3px] focus-visible:outline-action-focus ${
                                state.mode === 'usd'
                                    ? 'bg-action-primary text-foreground-over-color-primary'
                                    : 'bg-background-page text-foreground-primary'
                            }`}
                        >
                            USD budget
                        </button>
                        <button
                            type="button"
                            onClick={() =>
                                setState({
                                    mode: 'local',
                                    amount: state.mode === 'usd' ? Math.round(state.amount * activeRate) : state.amount,
                                })
                            }
                            className={`h-11 rounded-sm border border-border-default px-4 text-label-l transition-colors duration-fast focus-visible:outline-[3px] focus-visible:outline-action-focus ${
                                state.mode === 'local'
                                    ? 'bg-action-primary text-foreground-over-color-primary'
                                    : 'bg-background-page text-foreground-primary'
                            }`}
                        >
                            {localCurrencyCode} bill
                        </button>
                    </div>
                </div>

                {/* Amount input + quick trip presets */}
                <div className="mb-6">
                    <label htmlFor="calc-amount" className="mb-2 block text-label-l text-foreground-primary">
                        {state.mode === 'usd'
                            ? `How much are you spending in ${countryName}? (USD)`
                            : `Enter the bill or price in ${localCurrencyCode} (${localCurrencySymbol})`}
                    </label>
                    <div className="relative">
                        <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-heading-xs text-foreground-secondary">
                            {state.mode === 'usd' ? '$' : localCurrencySymbol}
                        </span>
                        <input
                            id="calc-amount"
                            type="number"
                            min={1}
                            step={state.mode === 'usd' ? 10 : 100}
                            value={Number.isFinite(state.amount) ? state.amount : ''}
                            onChange={(e) => {
                                const parsed = parseFloat(e.target.value)
                                setState({ amount: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 })
                            }}
                            className="h-14 w-full rounded-sm border border-border-default bg-background-page pr-4 pl-14 text-heading-s text-foreground-primary focus-visible:outline-[3px] focus-visible:outline-action-focus"
                        />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {presets.map((preset) => {
                            const targetAmount = state.mode === 'usd' ? preset.usd : Math.round(preset.usd * activeRate)
                            return (
                                <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() => setState({ amount: targetAmount })}
                                    className="h-11 rounded-sm border border-border-default bg-background-page px-3 text-body-s-semibold text-foreground-primary transition-colors duration-fast hover:bg-action-primary focus-visible:outline-[3px] focus-visible:outline-action-focus active:bg-action-primary-press"
                                >
                                    {preset.label}
                                </button>
                            )
                        })}
                    </div>
                </div>

                {/* Foreign card assumptions */}
                {!hideCardComparison && (
                    <div className="mb-8 grid gap-6 md:grid-cols-2">
                        <div>
                            <span className="mb-2 block text-label-l text-foreground-primary">
                                Your foreign card FX fee: {state.cardFee}%
                            </span>
                            <div className="flex gap-2">
                                {FX_FEE_PRESETS.map((fee) => (
                                    <button
                                        key={fee}
                                        type="button"
                                        onClick={() => setState({ cardFee: fee })}
                                        className={`h-11 flex-1 rounded-sm border border-border-default text-label-l transition-colors duration-fast focus-visible:outline-[3px] focus-visible:outline-action-focus ${
                                            state.cardFee === fee
                                                ? 'bg-action-primary text-foreground-over-color-primary'
                                                : 'bg-background-page text-foreground-primary'
                                        }`}
                                    >
                                        {fee}%
                                    </button>
                                ))}
                            </div>
                            <p className="mt-2 text-body-xs text-foreground-secondary">
                                Most non-travel US/EU debit and credit cards charge 1%–3% foreign transaction fees.
                            </p>
                        </div>

                        <div>
                            <label htmlFor="calc-gap" className="mb-2 block text-label-l text-foreground-primary">
                                {cardRateGapLabel}: {state.cardGap}%
                            </label>
                            <div className="mb-2 flex gap-2">
                                {RATE_GAP_PRESETS.map((gap) => (
                                    <button
                                        key={gap}
                                        type="button"
                                        onClick={() => setState({ cardGap: gap })}
                                        className={`h-11 flex-1 rounded-sm border border-border-default text-label-l transition-colors duration-fast focus-visible:outline-[3px] focus-visible:outline-action-focus ${
                                            state.cardGap === gap
                                                ? 'bg-action-primary text-foreground-over-color-primary'
                                                : 'bg-background-page text-foreground-primary'
                                        }`}
                                    >
                                        {gap}%
                                    </button>
                                ))}
                            </div>
                            <input
                                id="calc-gap"
                                type="range"
                                min={0}
                                max={12}
                                step={0.5}
                                value={state.cardGap}
                                onChange={(e) => setState({ cardGap: parseFloat(e.target.value) })}
                                className="h-11 w-full accent-action-primary"
                            />
                            <p className="mt-1 text-body-xs text-foreground-secondary">{cardRateGapHint}</p>
                        </div>
                    </div>
                )}

                {/* Comparison results */}
                <div className={hideCardComparison ? 'grid gap-4' : 'grid gap-4 md:grid-cols-2'}>
                    <div className="rounded-sm border-2 border-border-default bg-background-brand p-4">
                        <p className="text-label-m tracking-wide text-foreground-primary uppercase">
                            Peanut {qrNetworkName} QR
                        </p>
                        <p className="mt-2 text-heading-m text-foreground-primary">
                            {state.mode === 'usd'
                                ? `${localCurrencySymbol} ${formatMoney(result.peanutLocalAmount, localDecimals)}`
                                : `$${formatMoney(result.peanutUsdCost, 2)} USD`}
                        </p>
                        <p className="mt-2 text-body-s text-foreground-primary">
                            $0 Peanut fee · Rate locked before you confirm · No local tax ID required for foreigners
                        </p>
                    </div>

                    {!hideCardComparison && (
                        <div className="rounded-sm border border-border-default bg-background-page p-4">
                            <p className="text-label-m tracking-wide text-foreground-secondary uppercase">
                                Hypothetical Foreign Card Scenario
                            </p>
                            <p className="mt-2 text-heading-m text-foreground-primary">
                                {state.mode === 'usd'
                                    ? `${localCurrencySymbol} ${formatMoney(result.cardLocalAmount, localDecimals)}`
                                    : `$${formatMoney(result.cardUsdCost, 2)} USD`}
                            </p>
                            <p className="mt-2 text-body-s text-foreground-secondary">
                                Modeled rate: 1 USD ≈ {localCurrencySymbol}{' '}
                                {formatMoney(result.cardEffectiveRate, localDecimals)} ({state.cardFee}% assumed FX fee
                                + {state.cardGap}% assumed spread; not a live card quote)
                            </p>
                        </div>
                    )}
                </div>

                {/* Comparison summary */}
                {result.valid && (
                    <div className="mt-6 rounded-sm border border-border-default bg-background-page p-4">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div>
                                {hideCardComparison ? (
                                    <>
                                        <p className="text-label-l text-foreground-secondary">
                                            Transparent rate before you pay
                                        </p>
                                        <p className="text-body-m text-foreground-primary">
                                            Compare this {isLive ? 'live' : 'indicative'} {qrNetworkName} quote with
                                            your card issuer&apos;s current {localCurrencyCode} rate and fees before you
                                            confirm.
                                        </p>
                                    </>
                                ) : (
                                    <>
                                        <p className="text-label-l text-foreground-secondary">
                                            Illustrative difference (hypothetical card fee scenario)
                                        </p>
                                        <p className="text-heading-s text-foreground-primary">
                                            {result.usdDifference > 0
                                                ? state.mode === 'usd'
                                                    ? `+${localCurrencySymbol} ${formatMoney(result.localDifference, localDecimals)} more ${localCurrencyCode} (~$${formatMoney(result.usdDifference, 2)} equivalent for the same purchase)`
                                                    : `~$${formatMoney(result.usdDifference, 2)} USD less (~${formatMoney(result.effectiveSavingsPct, 1)}%) for this ${localCurrencyCode} bill`
                                                : `Even with a 0% FX fee card, test a 3%–10% spread above — or pay ${qrNetworkName} QRs at shops that don't accept foreign cards`}
                                        </p>
                                    </>
                                )}
                            </div>
                            <Button href={ctaHref} variant="primary" size="large">
                                {ctaLabel}
                            </Button>
                        </div>
                    </div>
                )}

                <p className="mt-4 text-body-xs text-foreground-secondary">
                    {hideCardComparison ? (
                        <>
                            Indicative quote using{' '}
                            {isLive
                                ? `Peanut's live ${qrNetworkName} rate${rateTimestamp ? ` (fetched ${rateTimestamp.slice(0, 16).replace('T', ' ')} UTC)` : ''}`
                                : 'the indicative or custom rate shown above'}
                            . Always check the final locked quote in the Peanut app before confirming.
                        </>
                    ) : (
                        <>
                            Illustrative scenario only: Peanut&apos;s {qrNetworkName} QR side uses{' '}
                            {isLive
                                ? `Peanut's live quote${rateTimestamp ? ` (fetched ${rateTimestamp.slice(0, 16).replace('T', ' ')} UTC)` : ''}`
                                : 'the indicative or custom rate shown above'}
                            ; the foreign card side is a hypothetical fee scenario modeled from your selected
                            percentages, not a live Visa or Mastercard quote. Actual card-network exchange rates and
                            issuer fees vary by bank and day. Always check the final locked quote in the Peanut app
                            before confirming.
                        </>
                    )}
                </p>

                <div className="mt-6 flex flex-wrap gap-4 border-t border-border-default pt-4 text-body-s-semibold">
                    <Link
                        href={qrPageHref}
                        className="underline hover:text-foreground-secondary active:text-foreground-primary"
                    >
                        {qrPageLabel} →
                    </Link>
                    <Link
                        href={guideHref}
                        className="underline hover:text-foreground-secondary active:text-foreground-primary"
                    >
                        {guideLabel} →
                    </Link>
                </div>
            </Card>
        </div>
    )
}
