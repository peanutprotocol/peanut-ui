'use client'

import { useState } from 'react'
import Image from 'next/image'
import { parseAsFloat, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { CARD_SURFACE, Card } from '@/components/0_Bruddle/Card'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Icon } from '@/components/Global/Icons/Icon'
import { ProductSplitHero } from '@/components/Marketing/ProductSplitHero'
import { StarLpCta } from '@/components/Marketing/StarLp/StarLpCta'
import { getCurrencyFlagUrl } from '@/constants/countryCurrencyMapping'
import { parseAsAmount } from '@/utils/amount-param'
import { formatAmountNumber, formatFiatRate } from '@/utils/currency'
import { calculateFreelancerSalaryComparison, type SalaryCorridor } from './salary-calculator.utils'

export interface FreelancerSalaryCalculatorProps {
    /** Live indicative local currency units per 1 USD (null falls back to illustrative rate). */
    rates: Record<SalaryCorridor, number | null>
    fallbackRates: Record<SalaryCorridor, number>
}

const CORRIDORS: readonly SalaryCorridor[] = ['ARS', 'BRL', 'EUR']
const USD_PRESETS = [1500, 3000, 5000] as const

const CORRIDOR_META: Record<
    SalaryCorridor,
    { label: string; symbol: string; decimals: number; destinationNote: string }
> = {
    ARS: {
        label: 'Argentina (ARS)',
        symbol: 'AR$',
        decimals: 0,
        destinationNote: 'Indicative digital dollar to peso conversion in Argentina.',
    },
    BRL: {
        label: 'Brazil (BRL)',
        symbol: 'R$',
        decimals: 2,
        destinationNote: 'Indicative digital dollar to Brazilian real conversion.',
    },
    EUR: {
        label: 'Europe (EUR)',
        symbol: '€',
        decimals: 2,
        destinationNote: 'Indicative digital dollar to euro SEPA bank payout.',
    },
}

function StepPill({ text }: { text: string }) {
    return (
        <span className="shadow-1 inline-flex items-center gap-2 rounded-full border border-border-default bg-background-default px-3 py-1 text-body-s-semibold whitespace-nowrap text-foreground-primary">
            <span>{text}</span>
        </span>
    )
}

export function FreelancerSalaryCalculator({ rates, fallbackRates }: FreelancerSalaryCalculatorProps) {
    const [params, setParams] = useQueryStates(
        {
            amount: parseAsAmount.withDefault('3000'),
            corridor: parseAsStringLiteral(CORRIDORS).withDefault('ARS'),
            fee: parseAsFloat.withDefault(0),
            flat: parseAsFloat.withDefault(0),
        },
        { shallow: true, history: 'replace' }
    )
    const [showCompare, setShowCompare] = useState(params.fee > 0 || params.flat > 0)

    const corridor = params.corridor
    const meta = CORRIDOR_META[corridor]
    const liveRate = rates[corridor]
    const effectiveRate = liveRate ?? fallbackRates[corridor]
    const isLive = liveRate !== null

    const parsedUsd = Number(params.amount)
    const usdAmount = Number.isFinite(parsedUsd) && parsedUsd > 0 ? parsedUsd : 0

    const result = calculateFreelancerSalaryComparison({
        usdAmount,
        corridor,
        peanutRate: effectiveRate,
        otherPlatformFeePct: params.fee,
        otherPlatformFlatFeeUsd: params.flat,
    })

    const usdFlag = getCurrencyFlagUrl('USD')
    const localFlag = getCurrencyFlagUrl(corridor)

    const tool = (
        <Card shadowSize="8" className="rounded-card border-2 p-4 sm:p-6">
            {/* Corridor switcher */}
            <div role="tablist" aria-label="Destination currency" className="grid grid-cols-3 gap-2">
                {CORRIDORS.map((code) => {
                    const active = code === corridor
                    const flag = getCurrencyFlagUrl(code)
                    return (
                        <button
                            key={code}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => void setParams({ corridor: code })}
                            className={`flex items-center justify-center gap-2 rounded-full border border-border-default px-3 py-2 text-body-s-semibold transition-colors duration-instant active:translate-y-0.5 ${
                                active
                                    ? 'shadow-1 bg-action-primary text-foreground-primary'
                                    : 'bg-background-default text-foreground-secondary hover:bg-background-page active:bg-background-selection'
                            }`}
                        >
                            {flag && <Image src={flag} width={16} height={16} alt="" className="size-4 rounded-full" />}
                            <span>{code}</span>
                        </button>
                    )
                })}
            </div>

            {/* Monthly USD invoice input */}
            <label
                className={`${CARD_SURFACE} mt-4 flex cursor-text items-center justify-between gap-3 rounded-sm px-4 py-3 focus-within:border-transparent focus-within:outline-[3px] focus-within:outline-action-focus`}
            >
                <span className="min-w-0 flex-1">
                    <span className="block text-body-s text-foreground-secondary">Monthly US invoice / salary</span>
                    <input
                        type="text"
                        autoComplete="off"
                        inputMode="decimal"
                        placeholder="3000"
                        aria-label="Monthly salary in USD"
                        value={params.amount}
                        onChange={(event) => {
                            const raw = event.target.value.replaceAll(',', '').trim()
                            if (!/^\d{0,9}(?:\.\d{0,2})?$/.test(raw)) return
                            void setParams({ amount: raw })
                        }}
                        className="mt-1 block h-10 w-full min-w-0 bg-transparent text-heading-m text-foreground-primary tabular-nums outline-none sm:text-heading-l"
                    />
                </span>
                <span className="flex shrink-0 items-center gap-2 rounded-full border border-border-default bg-background-default px-3 py-1 text-label-l text-foreground-primary">
                    {usdFlag && <Image src={usdFlag} width={20} height={20} alt="" className="size-5 rounded-full" />}
                    <span>USD</span>
                </span>
            </label>

            {/* Quick presets */}
            <div className="mt-3 flex flex-wrap gap-2">
                {USD_PRESETS.map((preset) => {
                    const active = usdAmount === preset
                    return (
                        <button
                            key={preset}
                            type="button"
                            aria-pressed={active}
                            onClick={() => void setParams({ amount: String(preset) })}
                            className={`h-9 rounded-full border border-border-default px-3 text-label-l text-foreground-primary tabular-nums transition-colors duration-instant active:translate-y-0.5 ${
                                active
                                    ? 'bg-background-selection'
                                    : 'bg-background-default hover:bg-background-page active:bg-background-selection'
                            }`}
                        >
                            ${formatAmountNumber(preset, 0, 0)}
                        </button>
                    )
                })}
            </div>

            {/* Indicative rate strip */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-body-s text-foreground-secondary tabular-nums">
                <span>
                    {isLive ? 'Indicative rate: ' : 'Illustrative rate: '}1 USD = {formatFiatRate(effectiveRate)}{' '}
                    {corridor}
                </span>
                <span className="text-body-xs">US ACH receive: $0 Peanut fee</span>
            </div>

            {/* Peanut result card */}
            <div
                role="status"
                aria-atomic="true"
                className="mt-4 rounded-sm bg-background-page p-4 ring-1 ring-border-default"
            >
                <div className="flex items-center justify-between gap-2">
                    <span className="text-body-s-semibold text-foreground-primary">You keep in Peanut</span>
                    <span className="text-body-xs-semibold rounded-full bg-gray-950 px-2 py-1 text-foreground-inverse">
                        $0 ACH fee
                    </span>
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-heading-m text-foreground-primary tabular-nums sm:text-heading-l">
                        {result.valid ? `$${formatAmountNumber(result.peanutUsdKept, 2, 2)}` : '$0.00'}
                    </span>
                    <span className="inline-flex items-center gap-2 text-body-m-semibold text-foreground-primary tabular-nums">
                        {localFlag && (
                            <Image src={localFlag} width={16} height={16} alt="" className="size-4 rounded-full" />
                        )}
                        <span>
                            ≈ {meta.symbol}
                            {result.valid
                                ? formatAmountNumber(result.peanutLocalAmount, meta.decimals, meta.decimals)
                                : '0'}
                        </span>
                    </span>
                </div>
                <p className="mt-2 text-body-xs text-foreground-secondary">{meta.destinationNote}</p>
            </div>

            {/* Optional hypothetical fee comparison */}
            <div className="mt-3 rounded-sm bg-background-page p-3 ring-1 ring-border-default">
                <button
                    type="button"
                    onClick={() => setShowCompare((v) => !v)}
                    aria-expanded={showCompare}
                    className="flex w-full items-center justify-between text-left text-body-s-semibold text-foreground-primary"
                >
                    <span>Compare against a hypothetical platform fee</span>
                    <Icon name={showCompare ? 'chevron-up' : 'chevron-down'} size={16} />
                </button>

                {showCompare && (
                    <div className="space-y-3 mt-3">
                        <div className="grid grid-cols-2 gap-3">
                            <label className="block">
                                <span className="block text-body-xs text-foreground-secondary">
                                    Platform % fee (0–5%)
                                </span>
                                <input
                                    type="number"
                                    min={0}
                                    max={5}
                                    step={0.5}
                                    value={params.fee}
                                    onChange={(event) => {
                                        const n = Number(event.target.value)
                                        void setParams({ fee: Number.isFinite(n) ? Math.min(5, Math.max(0, n)) : 0 })
                                    }}
                                    className={`${CARD_SURFACE} mt-1 w-full rounded-sm px-3 py-2 text-body-s text-foreground-primary tabular-nums`}
                                />
                            </label>
                            <label className="block">
                                <span className="block text-body-xs text-foreground-secondary">
                                    Flat USD fee ($0–$50)
                                </span>
                                <input
                                    type="number"
                                    min={0}
                                    max={50}
                                    step={1}
                                    value={params.flat}
                                    onChange={(event) => {
                                        const n = Number(event.target.value)
                                        void setParams({ flat: Number.isFinite(n) ? Math.min(50, Math.max(0, n)) : 0 })
                                    }}
                                    className={`${CARD_SURFACE} mt-1 w-full rounded-sm px-3 py-2 text-body-s text-foreground-primary tabular-nums`}
                                />
                            </label>
                        </div>

                        {result.valid && result.hasComparisonFees && (
                            <div className={`${CARD_SURFACE} rounded-sm p-3 text-body-s tabular-nums`}>
                                <div className="flex items-center justify-between">
                                    <span className="text-foreground-secondary">Hypothetical monthly fee saved</span>
                                    <span className="font-semibold text-foreground-primary">
                                        ${formatAmountNumber(result.monthlyUsdSaved, 2, 2)}/mo
                                    </span>
                                </div>
                                <div className="mt-1 flex items-center justify-between">
                                    <span className="text-foreground-secondary">Over 12 months</span>
                                    <span className="font-semibold text-foreground-primary">
                                        ${formatAmountNumber(result.annualUsdSaved, 2, 2)}/yr
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Primary CTA */}
            <div className="mt-4">
                <StarLpCta ground="white" qrPlacement="hero" className="w-full">
                    Get Peanut <Icon name="arrow-up-right" size={24} />
                </StarLpCta>
            </div>

            <div className="mt-4 text-body-xs text-foreground-secondary">
                <p>Peanut is not a bank. Accounts may not be available where you live.</p>
                <p>Rates are indicative. Check the final quote in the app before confirming.</p>
            </div>
        </Card>
    )

    const steps = (
        <div className="flex flex-wrap items-center gap-2">
            <StepPill text="US account in your name" />
            <StepPill text="$0 Peanut ACH fee" />
            <StepPill text="Self-custody USD" />
        </div>
    )

    return (
        <>
            <ProductSplitHero
                ground="sky"
                backHref="/us-europe-accounts"
                headline={
                    <span className="font-roboto-flex-extrabold block text-heading-m text-foreground-primary xs:text-headingSmall">
                        <span className="block">Keep more of your</span>
                        <span className="block">USD salary.</span>
                    </span>
                }
                lead="Receive US ACH payments in your name with $0 Peanut receive fees, hold digital dollars, or estimate local payouts in ARS, BRL, or EUR."
                steps={steps}
                tool={tool}
            />

            <nav
                aria-label="Remote worker payment guides"
                className="flex flex-wrap justify-center gap-x-6 gap-y-8 px-4 pt-8"
            >
                <LinkButton href="/us-europe-accounts" icon>
                    How US &amp; Europe accounts work
                </LinkButton>
                <LinkButton href="/en/use-cases/remote-workers" icon>
                    Full guide for remote workers
                </LinkButton>
                <LinkButton href="/en/help/get-paid" icon>
                    Who can pay into your account
                </LinkButton>
            </nav>
        </>
    )
}
