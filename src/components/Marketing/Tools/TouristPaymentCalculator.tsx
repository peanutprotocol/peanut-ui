'use client'

import { useState } from 'react'
import Image from 'next/image'
import { parseAsFloat, parseAsStringLiteral, useQueryStates } from 'nuqs'
import flagAr from '@/assets/illustrations/flag-ar.svg'
import flagBr from '@/assets/illustrations/flag-br.svg'
import { PEANUTMAN_MOBILE } from '@/assets/mascot'
import { MERCADO_PAGO, PIX } from '@/assets/payment-apps'
import { Accordion } from '@/components/0_Bruddle/Accordion'
import { BaseInput } from '@/components/0_Bruddle/BaseInput'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Tabs } from '@/components/0_Bruddle/Tabs'
import { Icon } from '@/components/Global/Icons/Icon'
import { ProductSplitHero } from '@/components/Marketing/ProductSplitHero'
import { StarLpCta } from '@/components/Marketing/StarLp/StarLpCta'
import { getCurrencyFlagUrl } from '@/constants/countryCurrencyMapping'
import { decimalCommaLocale, readDecimalCommaEdit, toDecimalCommaText, type DecimalMark } from '@/utils/amount-notation'
import { parseAsAmount } from '@/utils/amount-param'
import { formatAmountNumber, formatFiatRate } from '@/utils/currency'
import { calculateTouristPaymentComparison, clampNumber, type TouristCalculatorResult } from './calculator.utils'

export type TouristPaymentCalculatorProps = {
    subtitle: string
    liveRate: number | null
    fallbackRate: number
    rateTimestamp?: string
    qrPageHref: string
    guideHref: string
} & (
    | {
          localCurrencyCode: 'ARS'
          hideCardComparison?: false
          liveCardRate: number | null
          liveCardSourceLabel?: string
          cardRateTimestamp?: string
      }
    | {
          localCurrencyCode: 'BRL'
          hideCardComparison: true
      }
)

const DESTINATIONS = {
    ARS: {
        country: 'Argentina',
        flag: flagAr,
        network: 'Mercado Pago',
        logo: MERCADO_PAGO,
        benefit: 'No DNI needed',
        ground: 'sky',
    },
    BRL: {
        country: 'Brazil',
        flag: flagBr,
        network: 'Pix',
        logo: PIX,
        benefit: 'Pix keys or QR codes',
        ground: 'yellow',
    },
} as const
const USD_PRESETS = [50, 250, 1000]
const MODES = ['usd', 'local'] as const

function formatUtcStamp(iso?: string) {
    if (!iso || !iso.includes('T') || !Number.isFinite(Date.parse(iso))) return ''
    return ` · ${new Date(iso).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

function CurrencyRow({
    currency,
    label,
    amount,
    onChange,
}: {
    currency: 'USD' | 'ARS' | 'BRL'
    label: string
    amount: number
    onChange: (value: string) => void
}) {
    const [draft, setDraft] = useState<string | null>(null)
    const [mark, setMark] = useState<DecimalMark>(',')
    const flag = getCurrencyFlagUrl(currency)
    const locale = decimalCommaLocale(currency)
    const formatted = amount > 0 ? formatAmountNumber(amount, 2, 2, locale) : ''
    const value = draft ?? formatted
    const size = value.length > 10 ? 'text-heading-xs lg:text-heading-m' : 'text-heading-m lg:text-heading-l'

    return (
        <label className="flex cursor-text items-center gap-2 rounded-sm border border-border-default px-3 py-2 focus-within:border-transparent focus-within:outline-[3px] focus-within:outline-action-focus lg:px-4 lg:py-3">
            <span className="min-w-0 flex-1">
                <span className="block text-body-s text-foreground-secondary">{label}</span>
                <input
                    type="text"
                    autoComplete="off"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={value}
                    onFocus={(event) => {
                        // Focusing the rounded quote must not change the source amount.
                        const input = event.currentTarget
                        setMark(',')
                        setDraft(locale ? formatted : formatted.replaceAll(',', ''))
                        requestAnimationFrame(() => {
                            if (document.activeElement === input) input.select()
                        })
                    }}
                    onChange={(event) => {
                        const text = event.target.value.trim()
                        const local = locale ? readDecimalCommaEdit(value, text, mark) : null
                        const decimal = local?.text ?? text
                        const raw = /^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(decimal)
                            ? decimal.replaceAll(',', '')
                            : decimal.replace(',', '.')
                        if (!/^\d{0,12}(?:\.\d{0,2})?$/.test(raw)) return
                        if (local) setMark(local.mark)
                        setDraft(local ? toDecimalCommaText(raw, local.mark) : raw)
                        onChange(raw === '.' ? '' : raw)
                    }}
                    onBlur={() => setDraft(null)}
                    className={`block h-11 w-full min-w-0 bg-transparent text-foreground-primary tabular-nums outline-none ${size}`}
                />
            </span>
            <span className="flex shrink-0 items-center gap-2 text-body-m-semibold lg:text-heading-card">
                {flag && <Image src={flag} width={28} height={28} alt="" className="size-6 lg:size-8" />}
                {currency}
            </span>
        </label>
    )
}

function CardComparison({ result, live }: { result: TouristCalculatorResult; live: boolean }) {
    const difference = formatAmountNumber(Math.abs(result.usdDifference))
    const pct = result.effectiveSavingsPct >= 0.1 ? ` (${formatAmountNumber(result.effectiveSavingsPct, 1, 1)}%)` : ''
    const isSaving = result.usdDifference >= 0.005
    const isCardCheaper = result.usdDifference <= -0.005
    const comparison = isSaving
        ? `Save $${difference}${pct} with Peanut`
        : isCardCheaper
          ? `The card costs $${difference} less`
          : 'Both cost about the same'
    // In either editing direction compare the cost of the same peso bill, not two equal USD budgets.
    const cardCost = result.peanutUsdCost + result.usdDifference
    return (
        <div
            className={`flex items-center gap-3 rounded-sm p-3 ${isSaving ? 'bg-background-badge-success' : 'bg-background-disabled'}`}
        >
            <Icon name={isSaving ? 'check-circle' : 'credit-card'} size={24} className="shrink-0" />
            <div className="min-w-0 break-words tabular-nums">
                <p className="text-heading-card">{comparison}</p>
                <p className="text-body-s">
                    {live ? 'Same bill by card' : 'Hypothetical card'} · ${formatAmountNumber(cardCost)}
                </p>
            </div>
        </div>
    )
}

function PercentOptions({
    label,
    values,
    selected,
    onSelect,
}: {
    label: string
    values: number[]
    selected: number
    onSelect: (value: number) => void
}) {
    return (
        <div className="grid gap-2">
            <span className="text-body-s-semibold">{label}</span>
            <Tabs
                aria-label={label}
                fullWidth="stretch"
                value={String(selected)}
                onValueChange={(value) => onSelect(Number(value))}
                tabs={values.map((value) => ({ value: String(value), label: `${value}%` }))}
            />
        </div>
    )
}

function Converter(props: TouristPaymentCalculatorProps) {
    const { localCurrencyCode, liveRate, fallbackRate, hideCardComparison, rateTimestamp } = props
    const { network, logo } = DESTINATIONS[localCurrencyCode]
    const isLive = liveRate !== null
    const liveCardRate = hideCardComparison ? null : props.liveCardRate
    const hasLiveCardRate = liveCardRate !== null && Number.isFinite(liveCardRate) && liveCardRate > 0
    const isLiveComparison = isLive && hasLiveCardRate
    const [state, setState] = useQueryStates(
        {
            mode: parseAsStringLiteral(MODES).withDefault('usd'),
            amount: parseAsAmount.withDefault('1000'),
            cardFee: parseAsFloat.withDefault(isLiveComparison ? 0 : 3),
            cardGap: parseAsFloat.withDefault(0),
            customRate: parseAsFloat.withDefault(fallbackRate),
        },
        { shallow: true }
    )
    const [customRateDraft, setCustomRateDraft] = useState<string | null>(null)
    const activeRate =
        liveRate ?? (Number.isFinite(state.customRate) && state.customRate > 0 ? state.customRate : fallbackRate)
    const fee = clampNumber(state.cardFee, 0, 10)
    const gap = clampNumber(state.cardGap, 0, 12)
    const result = calculateTouristPaymentComparison({
        amount: Number(state.amount),
        mode: state.mode,
        peanutRate: activeRate,
        cardFxFeePct: fee,
        cardRateGapPct: gap,
        liveCardRate: isLiveComparison ? liveCardRate : null,
    })

    return (
        <Card shadowSize="8" className="border-2 p-4 lg:p-6">
            <CurrencyRow
                currency="USD"
                label="You spend"
                amount={result.peanutUsdCost}
                onChange={(amount) => setState({ mode: 'usd', amount: amount || '0' })}
            />
            <div className="mt-3 flex gap-2">
                {USD_PRESETS.map((usd) => (
                    <Button
                        key={usd}
                        type="button"
                        variant="secondary"
                        size="small"
                        shadowSize="2"
                        className="flex-1 aria-pressed:bg-background-selection"
                        aria-pressed={result.peanutUsdCost === usd}
                        onClick={() => setState({ mode: 'usd', amount: String(usd) })}
                    >
                        ${formatAmountNumber(usd)}
                    </Button>
                ))}
            </div>

            <div className="flex min-h-12 flex-wrap items-center gap-2 py-2 text-body-s tabular-nums">
                <Icon name={state.mode === 'usd' ? 'arrow-down' : 'arrow-up'} size={20} />
                <span>
                    {isLive ? 'Live rate' : 'Indicative'} · 1 USD ={' '}
                    {formatFiatRate(activeRate, decimalCommaLocale(localCurrencyCode))} {localCurrencyCode}
                </span>
            </div>
            <CurrencyRow
                currency={localCurrencyCode}
                label="They receive"
                amount={result.peanutLocalAmount}
                onChange={(amount) => setState({ mode: 'local', amount: amount || '0' })}
            />
            <div className="mt-3 flex items-center justify-between gap-2 text-body-s">
                <span className="flex items-center gap-2">
                    <Image src={logo} width={20} height={20} alt="" />
                    {network} QR
                </span>
                <span>$0 Peanut fee</span>
            </div>

            <div role="status" aria-atomic="true">
                {result.valid && (
                    <span className="sr-only">
                        {state.mode === 'usd'
                            ? `They receive ${formatAmountNumber(result.peanutLocalAmount)} ${localCurrencyCode}.`
                            : `You spend ${formatAmountNumber(result.peanutUsdCost)} USD.`}
                    </span>
                )}
                {!hideCardComparison && result.valid && (
                    <div className="mt-4">
                        <CardComparison result={result} live={isLiveComparison} />
                    </div>
                )}
            </div>
            <div className="mt-4 flex justify-center">
                <StarLpCta ground="white" qrPlacement="hero">
                    Get Peanut <Icon name="arrow-up-right" size={20} />
                </StarLpCta>
            </div>

            {(!hideCardComparison || !isLive) && (
                <Accordion type="single" collapsible variant="link" className="mt-2">
                    <Accordion.Item value="card-assumptions">
                        <Accordion.Trigger>
                            {hideCardComparison
                                ? `Adjust indicative rate (1 USD = ${formatFiatRate(activeRate, decimalCommaLocale(localCurrencyCode))} ${localCurrencyCode})`
                                : isLiveComparison
                                  ? `Adjust card fee (${fee}%)`
                                  : `Adjust card fee (${fee}%) and spread (${gap}%)`}
                        </Accordion.Trigger>
                        <Accordion.Content>
                            <div className="grid gap-4">
                                {!isLive && (
                                    <div className="grid gap-2">
                                        <span className="text-body-s-semibold">
                                            Custom rate ({localCurrencyCode} per USD)
                                        </span>
                                        <BaseInput
                                            aria-label={`Custom ${localCurrencyCode} per USD rate`}
                                            type="number"
                                            inputMode="decimal"
                                            min={0}
                                            step="any"
                                            value={customRateDraft ?? String(activeRate)}
                                            onChange={(event) => {
                                                const raw = event.target.value
                                                setCustomRateDraft(raw)
                                                const rate = Number(raw)
                                                if (Number.isFinite(rate) && rate > 0) setState({ customRate: rate })
                                            }}
                                            onBlur={() => setCustomRateDraft(null)}
                                            className="px-3 text-body-m tabular-nums"
                                        />
                                    </div>
                                )}
                                {!hideCardComparison && (
                                    <PercentOptions
                                        label="Foreign transaction fee"
                                        values={[0, 1, 2, 3]}
                                        selected={fee}
                                        onSelect={(cardFee) => setState({ cardFee })}
                                    />
                                )}
                                {!hideCardComparison && !isLiveComparison && (
                                    <div>
                                        <PercentOptions
                                            label="Card network spread"
                                            values={[0, 3, 5, 10]}
                                            selected={gap}
                                            onSelect={(cardGap) => setState({ cardGap })}
                                        />
                                        <input
                                            aria-label="Custom card network spread"
                                            aria-valuetext={`${gap}%`}
                                            type="range"
                                            min={0}
                                            max={12}
                                            step={0.5}
                                            value={gap}
                                            onChange={(event) => setState({ cardGap: Number(event.target.value) })}
                                            className="h-11 w-full accent-foreground-primary focus-visible:outline-[3px] focus-visible:outline-action-focus"
                                        />
                                    </div>
                                )}
                            </div>
                        </Accordion.Content>
                    </Accordion.Item>
                </Accordion>
            )}
            <div className={`text-body-xs text-foreground-secondary ${hideCardComparison ? 'mt-4 text-center' : ''}`}>
                {isLive && (
                    <p>
                        Peanut {network}
                        {formatUtcStamp(rateTimestamp)}
                    </p>
                )}
                {!hideCardComparison &&
                    (isLiveComparison ? (
                        <p>
                            {props.liveCardSourceLabel || 'Foreign card'}
                            {formatUtcStamp(props.cardRateTimestamp)}. Card rates and fees vary.
                        </p>
                    ) : (
                        <p>
                            Example only. Card rate assumes a {gap}% spread and {fee}% fee.
                        </p>
                    ))}
                <p>Check the final quote in the app before you pay.</p>
            </div>
        </Card>
    )
}

export function TouristPaymentCalculator(props: TouristPaymentCalculatorProps) {
    const { country, flag, network, benefit, ground } = DESTINATIONS[props.localCurrencyCode]
    // Only an explicit visit to the QR guide should carry the calculator's campaign tags.
    const [backHref] = props.qrPageHref.split('?')
    return (
        <>
            <ProductSplitHero
                ground={ground}
                backHref={backHref}
                headline={
                    <span className="font-roboto-flex-extrabold block text-heading-m xs:text-headingSmall md:text-heading lg:text-headingMedium">
                        Pay in{' '}
                        <Image
                            src={flag}
                            alt=""
                            priority
                            className="absolute top-4 right-4 h-auto w-12 -rotate-6 md:static md:inline-block md:w-16 md:align-top lg:w-24"
                        />
                        <span className="md:block">{country}.</span>
                    </span>
                }
                lead={props.subtitle}
                art={
                    <div className="flex items-center gap-6 lg:gap-8">
                        <Image
                            src={PEANUTMAN_MOBILE}
                            alt=""
                            sizes="(min-width: 1024px) 160px, 112px"
                            className="h-auto w-28 lg:w-40"
                        />
                        <ul className="grid gap-3 text-body-m-semibold lg:text-heading-card">
                            {[benefit, 'No local bank', 'Passport accepted'].map((item) => (
                                <li key={item} className="flex items-center gap-2">
                                    <Icon name="check-circle" size={20} />
                                    {item}
                                </li>
                            ))}
                        </ul>
                    </div>
                }
                tool={<Converter {...props} />}
            />
            {/* PR #4614 calls for a static divider and guide links in place of the usual moving band. */}
            <nav
                aria-label={`${country} payment guides`}
                className="flex flex-wrap justify-center gap-x-6 gap-y-8 px-4 pt-8"
            >
                <LinkButton href={props.qrPageHref} icon>
                    How {network} works
                </LinkButton>
                <LinkButton href={props.guideHref} icon>
                    Full guide for travelers
                </LinkButton>
            </nav>
        </>
    )
}
