'use client'

import { useState } from 'react'
import Image from 'next/image'
import { parseAsFloat, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { MERCADO_PAGO, PIX } from '@/assets/payment-apps'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Tabs } from '@/components/0_Bruddle/Tabs'
import { twMerge } from '@/utils/tw'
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
    /** Live foreign-card tourist rate (local currency per 1 USD before issuer FX fee), or null if unavailable. */
    liveCardRate?: number | null
    /** Clean provider label for liveCardRate (e.g. 'Visa CITE', 'Fiserv'), or empty string when generic. */
    liveCardSourceLabel?: string
    /** ISO timestamp of the live card-rate quote when available. */
    cardRateTimestamp?: string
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
    liveCardRate = null,
    liveCardSourceLabel = '',
    cardRateTimestamp,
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
    const isLive = liveRate !== null
    const activeLiveCardRate =
        !hideCardComparison && typeof liveCardRate === 'number' && Number.isFinite(liveCardRate) && liveCardRate > 0
            ? liveCardRate
            : null
    const hasLiveCardRate = activeLiveCardRate !== null
    const isLiveComparison = isLive && hasLiveCardRate
    const effectiveDefaultCardFee = isLiveComparison ? 0 : defaultCardFxFeePct

    const [state, setState] = useQueryStates(
        {
            mode: parseAsStringLiteral(MODE_OPTIONS).withDefault('usd'),
            amount: parseAsFloat.withDefault(defaultAmountUsd),
            cardFee: parseAsFloat.withDefault(effectiveDefaultCardFee),
            cardGap: parseAsFloat.withDefault(defaultCardRateGapPct),
            customRate: parseAsFloat.withDefault(fallbackRate),
        },
        { shallow: true }
    )

    const [amountDraft, setAmountDraft] = useState<string | null>(null)
    const [customRateDraft, setCustomRateDraft] = useState<string | null>(null)
    const activeRate = liveRate ?? state.customRate

    const result = calculateTouristPaymentComparison({
        amount: state.amount,
        mode: state.mode,
        peanutRate: activeRate,
        cardFxFeePct: state.cardFee,
        cardRateGapPct: state.cardGap,
        liveCardRate: isLiveComparison ? activeLiveCardRate : null,
    })

    const localDecimals = localCurrencyCode === 'ARS' ? 0 : 2
    const absUsdDiff = Math.abs(result.usdDifference)
    const absLocalDiff = Math.abs(result.localDifference)
    const cardTitle = isLiveComparison
        ? `Foreign Card (${liveCardSourceLabel ? `Live ${liveCardSourceLabel}` : 'Live'})`
        : 'Hypothetical Foreign Card Scenario'

    const handleModeChange = (nextMode: string) => {
        if (nextMode !== 'usd' && nextMode !== 'local') return
        if (nextMode === state.mode) return
        setAmountDraft(null)
        if (nextMode === 'usd') {
            setState({
                mode: 'usd',
                amount: Math.max(1, Math.round((state.amount / activeRate) * 100) / 100),
            })
        } else {
            setState({
                mode: 'local',
                amount: Math.round(state.amount * activeRate),
            })
        }
    }

    return (
        <div className="mx-auto max-w-4xl">
            <Card shadowSize="6" className="border-2 border-border-default p-4 md:p-6">
                {/* Top strip: live rate badge + Peanut rate + mode tabs */}
                <div className="mb-4 flex flex-col gap-3 border-b-2 border-border-default pb-4 md:flex-row md:items-center md:justify-between">
                    <div>
                        <span
                            className={twMerge(
                                'inline-flex w-fit items-center rounded-full border border-border-default px-3 py-1 text-label-m text-foreground-over-color-primary',
                                isLive ? 'bg-background-badge-success' : 'bg-background-badge-attention'
                            )}
                        >
                            {isLive ? 'Live Peanut QR rate' : 'Indicative rate (live feed unavailable)'}
                        </span>
                        {isLive ? (
                            <p className="font-roboto-flex-extrabold mt-2 text-heading-xs text-foreground-primary tabular-nums">
                                1 USD = {localCurrencySymbol} {formatMoney(activeRate, localDecimals)}{' '}
                                {localCurrencyCode}
                            </p>
                        ) : (
                            <div className="mt-2 flex items-center gap-2">
                                <span className="text-body-s-semibold text-foreground-secondary">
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
                                    className="input h-11 w-28 bg-background-page px-3 text-body-m-semibold tabular-nums"
                                />
                                <span className="text-body-s-semibold text-foreground-secondary">
                                    {localCurrencyCode}
                                </span>
                            </div>
                        )}
                    </div>
                    <Tabs
                        aria-label="Calculator input mode"
                        size="md"
                        value={state.mode}
                        onValueChange={handleModeChange}
                        tabs={[
                            { value: 'usd', label: 'USD budget' },
                            { value: 'local', label: `${localCurrencyCode} bill` },
                        ]}
                    />
                </div>

                {/* Amount input + 4 compact preset buttons */}
                <div>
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
                            value={
                                amountDraft ??
                                (Number.isFinite(state.amount) && state.amount > 0 ? String(state.amount) : '')
                            }
                            onChange={(e) => {
                                const raw = e.target.value
                                setAmountDraft(raw)
                                const parsed = parseFloat(raw)
                                setState({ amount: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 })
                            }}
                            onBlur={() => setAmountDraft(null)}
                            className="input font-roboto-flex-extrabold h-14 border-2 border-border-default bg-background-page pr-4 pl-14 text-heading-m text-foreground-primary tabular-nums"
                        />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        {presets.map((preset) => {
                            const targetAmount = state.mode === 'usd' ? preset.usd : Math.round(preset.usd * activeRate)
                            const isSelected = Math.abs(state.amount - targetAmount) < (state.mode === 'usd' ? 0.5 : 1)
                            return (
                                <Button
                                    key={preset.label}
                                    type="button"
                                    variant={isSelected ? 'primary' : 'secondary'}
                                    size="medium"
                                    shadowSize="2"
                                    onClick={() => {
                                        setAmountDraft(null)
                                        setState({ amount: targetAmount })
                                    }}
                                    className="min-h-11 w-fit"
                                >
                                    {preset.label}
                                </Button>
                            )
                        })}
                    </div>
                </div>

                {/* Above-the-fold result cards */}
                <div className={hideCardComparison ? 'mt-4 grid gap-4' : 'mt-4 grid gap-4 md:grid-cols-2'}>
                    <Card shadowSize="4" className="border-2 border-border-default bg-background-brand p-4">
                        <div className="flex items-center justify-between gap-2">
                            <p className="text-label-m text-foreground-over-color-primary uppercase">
                                Peanut {qrNetworkName} QR
                            </p>
                            <Image
                                src={localCurrencyCode === 'ARS' ? MERCADO_PAGO : PIX}
                                alt=""
                                width={24}
                                height={24}
                                className="size-6 shrink-0 rounded-full"
                            />
                        </div>
                        <p className="font-roboto-flex-extrabold mt-2 text-heading-l text-foreground-over-color-primary tabular-nums">
                            {state.mode === 'usd'
                                ? `${localCurrencySymbol} ${formatMoney(result.peanutLocalAmount, localDecimals)}`
                                : `$${formatMoney(result.peanutUsdCost, 2)} USD`}
                        </p>
                        <p className="mt-2 text-body-s text-foreground-over-color-primary">
                            $0 Peanut fee · Rate locked first · Passport only
                        </p>
                    </Card>

                    {!hideCardComparison && (
                        <Card className="bg-background-page p-4">
                            <p className="text-label-m text-foreground-secondary uppercase">{cardTitle}</p>
                            <p className="font-roboto-flex-extrabold mt-2 text-heading-l text-foreground-primary tabular-nums">
                                {state.mode === 'usd'
                                    ? `${localCurrencySymbol} ${formatMoney(result.cardLocalAmount, localDecimals)}`
                                    : `$${formatMoney(result.cardUsdCost, 2)} USD`}
                            </p>
                            <p className="mt-2 text-body-s text-foreground-secondary">
                                {isLiveComparison && activeLiveCardRate !== null ? (
                                    state.cardFee === 0 ? (
                                        <>
                                            Live {liveCardSourceLabel || 'card'} rate: 1 USD = {localCurrencySymbol}{' '}
                                            {formatMoney(result.cardEffectiveRate, localDecimals)} (0% issuer FX fee)
                                        </>
                                    ) : (
                                        <>
                                            Live {liveCardSourceLabel || 'card'} rate: 1 USD = {localCurrencySymbol}{' '}
                                            {formatMoney(activeLiveCardRate, localDecimals)} → {localCurrencySymbol}{' '}
                                            {formatMoney(result.cardEffectiveRate, localDecimals)} after {state.cardFee}
                                            % FX fee
                                        </>
                                    )
                                ) : (
                                    <>
                                        Modeled rate: 1 USD ≈ {localCurrencySymbol}{' '}
                                        {formatMoney(result.cardEffectiveRate, localDecimals)} ({state.cardFee}% assumed
                                        FX fee + {state.cardGap}% assumed spread; not a live card quote)
                                    </>
                                )}
                            </p>
                        </Card>
                    )}
                </div>

                {/* Comparison summary + primary CTA immediately below results */}
                {result.valid && (
                    <Card className="mt-4 bg-background-page p-4">
                        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                            <div>
                                {hideCardComparison ? (
                                    <>
                                        <p className="text-label-l text-foreground-secondary">
                                            Transparent rate before you pay
                                        </p>
                                        <p className="mt-1 text-body-m text-foreground-primary">
                                            Compare this {isLive ? 'live' : 'indicative'} {qrNetworkName} quote with
                                            your card issuer&apos;s current {localCurrencyCode} rate and fees before you
                                            confirm.
                                        </p>
                                    </>
                                ) : (
                                    <>
                                        <p className="text-label-l text-foreground-secondary">
                                            {isLiveComparison
                                                ? `Live comparison (${state.cardFee}% issuer FX fee)`
                                                : 'Illustrative difference (hypothetical card fee scenario)'}
                                        </p>
                                        <p className="font-roboto-flex-extrabold mt-1 text-heading-s text-foreground-primary tabular-nums">
                                            {result.usdDifference >= 0.005
                                                ? state.mode === 'usd'
                                                    ? `+${localCurrencySymbol} ${formatMoney(result.localDifference, localDecimals)} more ${localCurrencyCode} (~$${formatMoney(result.usdDifference, 2)} less, ~${formatMoney(result.effectiveSavingsPct, 1)}%)`
                                                    : `~$${formatMoney(result.usdDifference, 2)} USD less (~${formatMoney(result.effectiveSavingsPct, 1)}%) for this ${localCurrencyCode} bill`
                                                : result.usdDifference <= -0.005
                                                  ? state.mode === 'usd'
                                                      ? `Foreign card delivers +${localCurrencySymbol} ${formatMoney(absLocalDiff, localDecimals)} more ${localCurrencyCode} (~$${formatMoney(absUsdDiff, 2)} less) at ${state.cardFee}% FX fee — Peanut still works where cards aren't accepted`
                                                      : `Foreign card costs ~$${formatMoney(absUsdDiff, 2)} USD less at ${state.cardFee}% FX fee — Peanut still works at ${qrNetworkName} QRs where cards aren't accepted`
                                                  : isLiveComparison
                                                    ? `At ${state.cardFee}% FX fee, your card matches today's ${qrNetworkName} QR rate — test a higher bank fee below, or pay ${qrNetworkName} QRs where cards aren't accepted`
                                                    : `At ${state.cardFee}% FX fee and ${state.cardGap}% spread, both options cost the same — adjust the controls below or pay ${qrNetworkName} QRs where cards aren't accepted`}
                                        </p>
                                    </>
                                )}
                            </div>
                            <Button href={ctaHref} variant="primary" size="large" className="w-full shrink-0 md:w-fit">
                                {ctaLabel}
                            </Button>
                        </div>
                    </Card>
                )}

                {/* Foreign card settings in collapsed-by-default Accordion so mobile fold stays tight */}
                {!hideCardComparison && (
                    <div className="mt-4">
                        <Accordion type="single" collapsible>
                            <Accordion.Item value="card-assumptions">
                                <Accordion.Trigger>
                                    {isLiveComparison
                                        ? `Adjust your foreign card FX fee (${state.cardFee}%)`
                                        : `Customize foreign card FX fee (${state.cardFee}%) & spread (${state.cardGap}%)`}
                                </Accordion.Trigger>
                                <Accordion.Content forceMount>
                                    <div className={isLiveComparison ? 'grid gap-4' : 'grid gap-6 md:grid-cols-2'}>
                                        <div>
                                            <span className="mb-2 block text-label-l text-foreground-primary">
                                                Your foreign card FX fee: {state.cardFee}%
                                            </span>
                                            <div className="flex flex-wrap gap-2">
                                                {FX_FEE_PRESETS.map((fee) => (
                                                    <Button
                                                        key={fee}
                                                        type="button"
                                                        variant={state.cardFee === fee ? 'primary' : 'secondary'}
                                                        size="medium"
                                                        shadowSize="2"
                                                        onClick={() => setState({ cardFee: fee })}
                                                        className="flex-1"
                                                    >
                                                        {fee}%
                                                    </Button>
                                                ))}
                                            </div>
                                            <p className="mt-2 text-body-xs text-foreground-secondary">
                                                {isLiveComparison
                                                    ? 'Travel cards (Chase Sapphire, Capital One, Wise, Revolut) often charge 0%; standard bank cards charge 1%–3%.'
                                                    : 'Most non-travel US/EU debit and credit cards charge 1%–3% foreign transaction fees.'}
                                            </p>
                                        </div>

                                        {!isLiveComparison && (
                                            <div>
                                                <label
                                                    htmlFor="calc-gap"
                                                    className="mb-2 block text-label-l text-foreground-primary"
                                                >
                                                    {cardRateGapLabel}: {state.cardGap}%
                                                </label>
                                                <div className="mb-2 flex flex-wrap gap-2">
                                                    {RATE_GAP_PRESETS.map((gap) => (
                                                        <Button
                                                            key={gap}
                                                            type="button"
                                                            variant={state.cardGap === gap ? 'primary' : 'secondary'}
                                                            size="medium"
                                                            shadowSize="2"
                                                            onClick={() => setState({ cardGap: gap })}
                                                            className="flex-1"
                                                        >
                                                            {gap}%
                                                        </Button>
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
                                                    className="h-11 w-full accent-action-primary focus-visible:outline-[3px] focus-visible:outline-action-focus"
                                                />
                                                <p className="mt-1 text-body-xs text-foreground-secondary">
                                                    {cardRateGapHint}
                                                </p>
                                            </div>
                                        )}
                                    </div>
                                </Accordion.Content>
                            </Accordion.Item>
                        </Accordion>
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
                    ) : isLiveComparison ? (
                        <>
                            Indicative comparison using Peanut&apos;s live {qrNetworkName} quote
                            {rateTimestamp ? ` (${rateTimestamp.slice(0, 16).replace('T', ' ')} UTC)` : ''} and the live{' '}
                            {liveCardSourceLabel || 'foreign-card'} tourist rate
                            {cardRateTimestamp ? ` (${cardRateTimestamp.slice(0, 16).replace('T', ' ')} UTC)` : ''}.
                            Actual card-network settlement rates and issuer fees vary by bank and day. Always check the
                            final locked quote in the Peanut app before confirming.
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

                <div className="mt-6 flex flex-wrap gap-x-6 gap-y-8 border-t border-border-default pt-4">
                    <LinkButton href={qrPageHref} icon>
                        {qrPageLabel}
                    </LinkButton>
                    <LinkButton href={guideHref} icon>
                        {guideLabel}
                    </LinkButton>
                </div>
            </Card>
        </div>
    )
}
