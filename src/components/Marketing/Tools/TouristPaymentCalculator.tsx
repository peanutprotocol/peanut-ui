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
import { calculateTouristPaymentComparison } from './calculator.utils'

export interface TouristPaymentCalculatorProps {
    countryName?: string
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

function formatUtcStamp(iso?: string): string {
    if (!iso) return ''
    return `${iso.slice(0, 16).replace('T', ' ')} UTC`
}

function PercentPresetRow({
    values,
    activeValue,
    onSelect,
}: {
    values: readonly number[]
    activeValue: number
    onSelect: (value: number) => void
}) {
    return (
        <div className="flex flex-wrap gap-2">
            {values.map((value) => (
                <Button
                    key={value}
                    type="button"
                    variant={activeValue === value ? 'primary' : 'secondary'}
                    size="small"
                    shadowSize="2"
                    onClick={() => onSelect(value)}
                    className="flex-1"
                >
                    {value}%
                </Button>
            ))}
        </div>
    )
}

export function TouristPaymentCalculator({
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
    const peanutTimestamp = formatUtcStamp(rateTimestamp)
    const cardTimestamp = formatUtcStamp(cardRateTimestamp)
    const isSaving = result.usdDifference >= 0.005
    const isCardCheaper = result.usdDifference <= -0.005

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

    const inputPaddingClass = state.mode === 'usd' ? 'pl-10' : localCurrencyCode === 'ARS' ? 'pl-16' : 'pl-12'

    const peanutOutputText = !result.valid
        ? '—'
        : state.mode === 'usd'
          ? `${localCurrencySymbol} ${formatMoney(result.peanutLocalAmount, localDecimals)}`
          : `$${formatMoney(result.peanutUsdCost, 2)} USD`

    const cardOutputText = !result.valid
        ? '—'
        : state.mode === 'usd'
          ? `${localCurrencySymbol} ${formatMoney(result.cardLocalAmount, localDecimals)}`
          : `$${formatMoney(result.cardUsdCost, 2)} USD`

    const savingsHighlightText = isSaving
        ? state.mode === 'usd'
            ? `Save ~$${formatMoney(result.usdDifference, 2)} (${formatMoney(result.effectiveSavingsPct, 1)}%) · +${localCurrencySymbol} ${formatMoney(result.localDifference, localDecimals)} more`
            : `Save ~$${formatMoney(result.usdDifference, 2)} (${formatMoney(result.effectiveSavingsPct, 1)}%) on this bill`
        : isCardCheaper
          ? `Card is ~$${formatMoney(absUsdDiff, 2)} cheaper at ${state.cardFee}% fee — Peanut still works where cards aren't accepted.`
          : 'Pay 1M+ Mercado Pago QRs with your passport — no DNI needed.'

    const complianceFootnote = hideCardComparison
        ? `Indicative ${qrNetworkName} quote${isLive && peanutTimestamp ? ` (${peanutTimestamp})` : ''}. Always check the final locked quote in the Peanut app.`
        : isLiveComparison
          ? `Live ${qrNetworkName} quote${peanutTimestamp ? ` (${peanutTimestamp})` : ''} vs ${liveCardSourceLabel || 'foreign-card'} rate${cardTimestamp ? ` (${cardTimestamp})` : ''}. Card rates and issuer fees vary; check final quote in app.`
          : `${isLive ? `Live ${qrNetworkName} quote${peanutTimestamp ? ` (${peanutTimestamp})` : ''}` : 'Indicative rate above'} vs hypothetical ${state.cardFee}% fee / ${state.cardGap}% spread (not a live card quote). Check final quote in app.`

    return (
        <div className="mx-auto w-full max-w-xl">
            <Card shadowSize="6" className="border-2 border-border-default bg-background-default p-4 md:p-6">
                {/* Section 1: Input */}
                <div>
                    <div className="flex items-center justify-between gap-3">
                        <label htmlFor="calc-amount" className="text-body-s text-foreground-secondary">
                            {state.mode === 'usd' ? 'You spend' : 'Bill amount'}
                        </label>
                        <Tabs
                            aria-label="Calculator input mode"
                            size="md"
                            value={state.mode}
                            onValueChange={handleModeChange}
                            tabs={[
                                { value: 'usd', label: 'USD' },
                                { value: 'local', label: localCurrencyCode },
                            ]}
                        />
                    </div>

                    <div className="relative mt-3">
                        <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-body-l text-foreground-secondary">
                            {state.mode === 'usd' ? '$' : localCurrencySymbol}
                        </span>
                        <input
                            id="calc-amount"
                            type="number"
                            inputMode="decimal"
                            min={1}
                            step={state.mode === 'usd' ? 10 : 100}
                            placeholder="0"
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
                            className={`input h-14 border-2 border-border-default bg-background-page pr-4 text-heading-m text-foreground-primary tabular-nums ${inputPaddingClass}`}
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
                                    size="small"
                                    shadowSize="2"
                                    onClick={() => {
                                        setAmountDraft(null)
                                        setState({ amount: targetAmount })
                                    }}
                                    className="w-fit px-4"
                                >
                                    {preset.label}
                                </Button>
                            )
                        })}
                    </div>
                </div>

                <div aria-hidden="true" className="my-6 border-t border-border-default/15" />

                {/* Section 2: Focal Result */}
                <div>
                    <div className="flex items-center gap-2">
                        <Image
                            src={localCurrencyCode === 'ARS' ? MERCADO_PAGO : PIX}
                            alt=""
                            width={20}
                            height={20}
                            className="size-5 shrink-0 rounded-full"
                        />
                        <span className="text-body-s text-foreground-secondary">
                            {hideCardComparison ? `With Peanut ${qrNetworkName}` : `With Peanut ${qrNetworkName} QR`}
                        </span>
                    </div>

                    <p className="mt-1 text-heading-l text-foreground-primary tabular-nums md:text-heading-xl">
                        {peanutOutputText}
                    </p>

                    {!hideCardComparison && (
                        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-body-s text-foreground-secondary">
                            <span>
                                With a foreign card ({isLiveComparison ? liveCardSourceLabel || 'live' : 'hypothetical'}
                                )
                            </span>
                            <span className="tabular-nums">{cardOutputText}</span>
                        </div>
                    )}

                    {!hideCardComparison && result.valid && (
                        <div
                            className={
                                isSaving
                                    ? 'mt-4 rounded-sm border-2 border-border-default bg-background-brand px-4 py-3'
                                    : 'mt-4 rounded-sm border border-border-default bg-background-page px-4 py-3'
                            }
                        >
                            <p
                                className={
                                    isSaving
                                        ? 'text-heading-card text-foreground-over-color-primary tabular-nums'
                                        : 'text-body-s text-foreground-primary tabular-nums'
                                }
                            >
                                {savingsHighlightText}
                            </p>
                        </div>
                    )}

                    {isLive ? (
                        <p className="mt-3 text-body-xs text-foreground-secondary tabular-nums">
                            {hideCardComparison
                                ? `Live rate: 1 USD = ${localCurrencySymbol} ${formatMoney(activeRate, localDecimals)} · No CPF · $0 Peanut fee`
                                : `Live rate: 1 USD = ${localCurrencySymbol} ${formatMoney(activeRate, localDecimals)} · $0 Peanut fee · Rate locked before you pay`}
                        </p>
                    ) : (
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-body-xs text-foreground-secondary tabular-nums">
                            <span>Indicative rate: 1 USD = {localCurrencySymbol}</span>
                            <input
                                aria-label={`Custom ${localCurrencyCode} per USD rate`}
                                type="number"
                                inputMode="decimal"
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
                                className="input h-9 w-24 bg-background-page px-2 text-body-s tabular-nums"
                            />
                            <span>{localCurrencyCode}</span>
                        </div>
                    )}
                </div>

                {/* Section 3: Primary CTA */}
                <Button href={ctaHref} variant="primary" size="large" className="mt-6 w-full">
                    {ctaLabel}
                </Button>

                {/* Section 4: Collapsed Fee Controls (Argentina only) */}
                {!hideCardComparison && (
                    <div className="mt-4">
                        <Accordion type="single" collapsible variant="link">
                            <Accordion.Item value="card-assumptions">
                                <Accordion.Trigger className="text-foreground-secondary">
                                    {isLiveComparison
                                        ? `Card bank fee (${state.cardFee}%)`
                                        : `Card bank fee (${state.cardFee}%) & spread (${state.cardGap}%)`}
                                </Accordion.Trigger>
                                <Accordion.Content forceMount>
                                    <div
                                        className={
                                            isLiveComparison ? 'grid gap-4 pt-2' : 'grid gap-6 pt-2 md:grid-cols-2'
                                        }
                                    >
                                        <div>
                                            <span className="mb-2 block text-body-s text-foreground-secondary">
                                                Foreign card bank fee: {state.cardFee}%
                                            </span>
                                            <PercentPresetRow
                                                values={FX_FEE_PRESETS}
                                                activeValue={state.cardFee}
                                                onSelect={(fee) => setState({ cardFee: fee })}
                                            />
                                            <p className="mt-2 text-body-xs text-foreground-secondary">
                                                {isLiveComparison
                                                    ? 'Travel cards often charge 0%; standard bank cards charge 1%–3%.'
                                                    : 'Most non-travel bank cards charge 1%–3% foreign transaction fees.'}
                                            </p>
                                        </div>

                                        {!isLiveComparison && (
                                            <div>
                                                <label
                                                    htmlFor="calc-gap"
                                                    className="mb-2 block text-body-s text-foreground-secondary"
                                                >
                                                    {cardRateGapLabel}: {state.cardGap}%
                                                </label>
                                                <div className="mb-2">
                                                    <PercentPresetRow
                                                        values={RATE_GAP_PRESETS}
                                                        activeValue={state.cardGap}
                                                        onSelect={(gap) => setState({ cardGap: gap })}
                                                    />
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
            </Card>

            <p className="mt-4 text-center text-body-xs text-foreground-secondary">{complianceFootnote}</p>

            <div className="mt-4 flex flex-wrap justify-center gap-x-6 gap-y-8">
                <LinkButton href={qrPageHref} icon>
                    {qrPageLabel}
                </LinkButton>
                <LinkButton href={guideHref} icon>
                    {guideLabel}
                </LinkButton>
            </div>
        </div>
    )
}
