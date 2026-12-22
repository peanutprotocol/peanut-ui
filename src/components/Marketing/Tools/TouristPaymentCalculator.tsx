'use client'

import { type ReactNode, useState } from 'react'
import Image from 'next/image'
import { parseAsFloat, parseAsStringLiteral, useQueryStates } from 'nuqs'
import flagAr from '@/assets/illustrations/flag-ar.svg'
import flagBr from '@/assets/illustrations/flag-br.svg'
import { Card } from '@/components/0_Bruddle/Card'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Icon } from '@/components/Global/Icons/Icon'
import { ProductSplitHero } from '@/components/Marketing/ProductSplitHero'
import { StarLpCta } from '@/components/Marketing/StarLp/StarLpCta'
import { getCurrencyFlagUrl } from '@/constants/countryCurrencyMapping'
import type { ToolLocale } from '@/lib/seo/tools.types'
import { decimalCommaLocale, readDecimalCommaEdit, toDecimalCommaText, type DecimalMark } from '@/utils/amount-notation'
import { parseAsAmount } from '@/utils/amount-param'
import { formatAmountNumber, formatFiatRate } from '@/utils/currency'
import { calculateTouristPaymentComparison, clampNumber, type TouristCalculatorResult } from './calculator.utils'
import { ARGENTINA_CALCULATOR_COPY, BRAZIL_CALCULATOR_COPY, type TouristCalculatorCopy } from './toolsCopy'

export type TouristPaymentCalculatorProps = {
    locale?: ToolLocale
    subtitle?: string
    liveRate: number | null
    fallbackRate: number
    qrPageHref: string
    guideHref: string
} & (
    | {
          localCurrencyCode: 'ARS'
          hideCardComparison?: false
          liveCardRate: number | null
      }
    | {
          localCurrencyCode: 'BRL'
          hideCardComparison: true
      }
)

const DESTINATIONS = {
    ARS: {
        flag: flagAr,
        ground: 'sky',
        presets: [50_000, 250_000, 1_000_000],
        defaultAmount: '1000000',
    },
    BRL: {
        flag: flagBr,
        ground: 'yellow',
        presets: [100, 500, 1_000],
        defaultAmount: '1000',
    },
} as const

const MODES = ['local', 'usd'] as const

function LocalAmountInput({
    currency,
    amount,
    onChange,
    draft,
    setDraft,
    mark,
    setMark,
    copy,
}: {
    currency: 'ARS' | 'BRL'
    amount: number
    onChange: (value: string) => void
    draft: string | null
    setDraft: (value: string | null) => void
    mark: DecimalMark
    setMark: (value: DecimalMark) => void
    copy: TouristCalculatorCopy
}) {
    const flag = getCurrencyFlagUrl(currency)
    const locale = decimalCommaLocale(currency)
    const formatted = amount > 0 ? formatAmountNumber(amount, 2, 2, locale) : ''
    const value = draft ?? formatted
    const size = value.length > 10 ? 'text-heading-s sm:text-heading-m' : 'text-heading-m sm:text-heading-l'

    return (
        <label className="flex cursor-text items-center justify-between gap-3 rounded-card border border-border-default bg-background-default px-4 py-3 focus-within:border-transparent focus-within:outline-[3px] focus-within:outline-action-focus">
            <span className="min-w-0 flex-1">
                <span className="block text-body-s text-foreground-secondary">{copy.ifYouSpend}</span>
                <input
                    type="text"
                    autoComplete="off"
                    inputMode="decimal"
                    placeholder="0"
                    aria-label={copy.amountAriaLabel(currency)}
                    value={value}
                    onFocus={(event) => {
                        // Focusing the rounded quote selects the raw digits without shifting the bill.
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
                    className={`mt-0.5 block h-10 w-full min-w-0 bg-transparent text-foreground-primary tabular-nums outline-none ${size}`}
                />
            </span>
            <span className="flex shrink-0 items-center gap-2 rounded-full border border-border-default bg-background-default px-3 py-1 text-label-l text-foreground-primary">
                {flag && <Image src={flag} width={20} height={20} alt="" className="size-5 rounded-full" />}
                {currency}
            </span>
        </label>
    )
}

function ArgentinaComparison({
    result,
    live,
    assumedFeePct,
    copy,
}: {
    result: TouristCalculatorResult
    live: boolean
    assumedFeePct: number
    copy: TouristCalculatorCopy
}) {
    const isSaving = result.valid && result.usdDifference >= 0.005
    const showBest = live && isSaving
    const isCardCheaper = result.valid && result.usdDifference <= -0.005
    const difference = formatAmountNumber(Math.abs(result.usdDifference))
    const pct =
        result.effectiveSavingsPct >= 0.1 ? copy.pctLess(formatAmountNumber(result.effectiveSavingsPct, 1, 1)) : ''
    // Always compare the cost of the same peso bill across both methods.
    const cardCost = result.peanutUsdCost + result.usdDifference

    return (
        <>
            <div className="relative mt-3 grid grid-cols-2 gap-3">
                <div
                    className={`relative flex flex-col items-center justify-center rounded-card px-3 py-4 text-center ${
                        showBest
                            ? 'border-2 border-border-default bg-background-badge-success shadow-4'
                            : 'border border-border-default bg-background-default'
                    }`}
                >
                    {showBest && (
                        <span className="absolute -top-3 right-3 inline-flex items-center gap-1 rounded-full bg-foreground-primary px-2 py-0.5 text-label-m text-foreground-inverse">
                            <Icon name="check" size={16} />
                            {copy.bestBadge}
                        </span>
                    )}
                    <Icon name="qr-code" size={24} className="text-foreground-primary" />
                    <span className="mt-2 text-body-s-semibold text-foreground-primary">{copy.withPeanut}</span>
                    <span className="mt-1 text-heading-xs text-foreground-primary tabular-nums xs:text-heading-s">
                        {result.valid ? `$${formatAmountNumber(result.peanutUsdCost)}` : '—'}
                    </span>
                    <span className="mt-1 text-body-xs text-foreground-secondary">{copy.arsPeanutNote}</span>
                </div>

                <span
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-1/2 z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-border-default bg-background-default text-label-m text-foreground-primary"
                >
                    {copy.vsLabel}
                </span>

                <div className="flex flex-col items-center justify-center rounded-card border border-border-subtle bg-background-page px-3 py-4 text-center">
                    <Icon name="credit-card" size={24} className="text-foreground-secondary" />
                    <span className="mt-2 text-body-s-semibold text-foreground-secondary">{copy.withYourCard}</span>
                    <span className="mt-1 text-heading-xs text-foreground-secondary tabular-nums xs:text-heading-s">
                        {result.valid ? `$${formatAmountNumber(cardCost)}` : '—'}
                    </span>
                    <span className="mt-1 text-body-xs text-foreground-secondary">
                        {live ? copy.cardLiveNote : copy.cardHypotheticalNote(assumedFeePct)}
                    </span>
                </div>
            </div>

            {result.valid ? (
                showBest ? (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-card border-2 border-border-default bg-background-badge-success px-4 py-3 shadow-4">
                        <span className="text-heading-xs text-foreground-primary tabular-nums">
                            {copy.youSave(difference)}
                        </span>
                        {pct && (
                            <span className="shrink-0 rounded-full border border-border-default bg-background-default px-3 py-1 text-label-l text-foreground-primary tabular-nums">
                                {pct}
                            </span>
                        )}
                    </div>
                ) : (
                    <div className="mt-3 rounded-card border border-border-default bg-background-page px-4 py-3 text-body-m-semibold text-foreground-primary tabular-nums">
                        {!live
                            ? isSaving
                                ? copy.hypotheticalCardMore(difference)
                                : isCardCheaper
                                  ? copy.hypotheticalCardLess(difference)
                                  : copy.bothCostSame
                            : isCardCheaper
                              ? copy.yourCardLess(difference)
                              : copy.bothCostSame}
                    </div>
                )
            ) : (
                <div className="mt-3 rounded-card border border-border-subtle bg-background-page px-4 py-3 text-body-s text-foreground-secondary">
                    {copy.enterAmountToCompare}
                </div>
            )}
        </>
    )
}

function BrazilPixCost({ result, copy }: { result: TouristCalculatorResult; copy: TouristCalculatorCopy }) {
    return (
        <div className="mt-3 flex items-center justify-between gap-4 rounded-card border-2 border-border-default bg-background-badge-success px-4 py-4 shadow-4">
            <div className="flex min-w-0 items-center gap-3">
                <Icon name="qr-code" size={24} className="shrink-0 text-foreground-primary" />
                <div className="min-w-0">
                    <p className="text-body-m-semibold text-foreground-primary">{copy.withPeanut}</p>
                    <p className="text-body-xs text-foreground-secondary">{copy.brlPeanutNote}</p>
                </div>
            </div>
            <span className="shrink-0 text-heading-m text-foreground-primary tabular-nums">
                {result.valid ? `$${formatAmountNumber(result.peanutUsdCost)}` : '—'}
            </span>
        </div>
    )
}

function NarrativePill({ leading, label }: { leading: ReactNode; label: string }) {
    return (
        <span className="shadow-2 inline-flex items-center gap-1 rounded-full border border-border-default bg-background-default px-2 py-1 text-label-m whitespace-nowrap text-foreground-primary sm:px-3">
            {leading}
            <span>{label}</span>
        </span>
    )
}

function NarrativePills({
    firstStep,
    secondStep,
    thirdStep,
}: {
    firstStep: string
    secondStep: string
    thirdStep: string
}) {
    return (
        <div className="flex flex-wrap items-center justify-center gap-1 sm:justify-between sm:gap-2">
            <NarrativePill leading={<Icon name="qr-code" size={16} className="shrink-0" />} label={firstStep} />
            <span aria-hidden className="text-label-m text-foreground-primary">
                →
            </span>
            <NarrativePill
                leading={
                    <IconBubble {...CONCEPT_ICONS.balance} size="xs" className="size-5 border border-border-default" />
                }
                label={secondStep}
            />
            <span aria-hidden className="text-label-m text-foreground-primary">
                →
            </span>
            <NarrativePill
                leading={
                    <span className="grid size-5 shrink-0 place-items-center rounded-full border border-border-default bg-pink-200 text-foreground-primary">
                        <Icon name="check" size={16} />
                    </span>
                }
                label={thirdStep}
            />
        </div>
    )
}

export function TouristPaymentCalculator(props: TouristPaymentCalculatorProps) {
    const { localCurrencyCode, liveRate, fallbackRate, hideCardComparison, locale = 'en' } = props
    const { flag, ground, presets, defaultAmount } = DESTINATIONS[localCurrencyCode]
    const copy = localCurrencyCode === 'BRL' ? BRAZIL_CALCULATOR_COPY[locale] : ARGENTINA_CALCULATOR_COPY[locale]
    const localLocale = decimalCommaLocale(localCurrencyCode)
    const isLive = liveRate !== null
    const liveCardRate = hideCardComparison ? null : props.liveCardRate
    const hasLiveCardRate = liveCardRate !== null && Number.isFinite(liveCardRate) && liveCardRate > 0
    const isLiveComparison = isLive && hasLiveCardRate

    const [state, setState] = useQueryStates(
        {
            mode: parseAsStringLiteral(MODES).withDefault('local'),
            amount: parseAsAmount.withDefault(defaultAmount),
            cardFee: parseAsFloat.withDefault(isLiveComparison ? 0 : 3),
            cardGap: parseAsFloat.withDefault(0),
            customRate: parseAsFloat.withDefault(fallbackRate),
        },
        { shallow: true }
    )
    const [draft, setDraft] = useState<string | null>(null)
    const [mark, setMark] = useState<DecimalMark>(',')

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

    const liveSavingsPct =
        isLiveComparison && liveRate > 0 ? (1 - liveCardRate / (liveRate * (1 + fee / 100))) * 100 : 0
    const roundedLivePct = Math.round(liveSavingsPct)
    const livePeanutBeatsCard = isLiveComparison && roundedLivePct >= 1

    const lead =
        props.subtitle ??
        (localCurrencyCode === 'BRL'
            ? isLive
                ? copy.leadLive
                : copy.leadFallback
            : livePeanutBeatsCard && copy.leadBeatsCard
              ? copy.leadBeatsCard
              : copy.leadFallback)

    const thirdStep =
        localCurrencyCode === 'BRL'
            ? copy.thirdStepFallback
            : livePeanutBeatsCard && copy.thirdStepBeatsCard
              ? copy.thirdStepBeatsCard(roundedLivePct)
              : copy.thirdStepFallback

    // Only an explicit visit to the QR guide should carry the calculator's campaign tags.
    const [backHref] = props.qrPageHref.split('?')

    return (
        <>
            <ProductSplitHero
                ground={ground}
                backHref={backHref}
                headerRight={<Image src={flag} alt="" priority className="h-auto w-12 shrink-0" />}
                headline={
                    <span className="font-roboto-flex-extrabold block text-heading-m text-foreground-primary xs:text-headingSmall">
                        <span className="block">{copy.headlineLines[0]}</span>
                        <span className="block">{copy.headlineLines[1]}</span>
                    </span>
                }
                lead={lead}
                steps={<NarrativePills firstStep={copy.firstStep} secondStep={copy.secondStep} thirdStep={thirdStep} />}
                tool={
                    <Card shadowSize="8" className="rounded-card border-2 p-4 sm:p-6">
                        <LocalAmountInput
                            currency={localCurrencyCode}
                            amount={result.peanutLocalAmount}
                            draft={draft}
                            setDraft={setDraft}
                            mark={mark}
                            setMark={setMark}
                            copy={copy}
                            onChange={(amount) => setState({ mode: 'local', amount: amount || '0' })}
                        />

                        <div className="mt-3 flex flex-wrap gap-2">
                            {presets.map((preset) => {
                                const isActive = state.mode === 'local' && Number(state.amount) === preset
                                return (
                                    <button
                                        key={preset}
                                        type="button"
                                        aria-pressed={isActive}
                                        onClick={() => {
                                            setDraft(null)
                                            setMark(',')
                                            setState({ mode: 'local', amount: String(preset) })
                                        }}
                                        className={`relative h-9 rounded-full border border-border-default px-3 text-label-l text-foreground-primary tabular-nums transition-colors duration-instant after:absolute after:-inset-1 focus-visible:outline-[3px] focus-visible:outline-action-focus active:translate-y-0.5 ${
                                            isActive
                                                ? 'bg-background-selection'
                                                : 'bg-background-default hover:bg-background-page active:bg-background-selection'
                                        }`}
                                    >
                                        {formatAmountNumber(preset, 0, 0, localLocale)}
                                    </button>
                                )
                            })}
                        </div>

                        <p className="mt-3 text-body-s text-foreground-secondary tabular-nums">
                            {isLive ? '' : copy.indicativePrefix}1 USD = {formatFiatRate(activeRate, localLocale)}{' '}
                            {localCurrencyCode}
                        </p>

                        <div role="status" aria-atomic="true" className="mt-4">
                            {result.valid && (
                                <span className="sr-only">
                                    {copy.srSummary(
                                        formatAmountNumber(result.peanutUsdCost),
                                        formatAmountNumber(result.peanutLocalAmount, 2, 2, localLocale),
                                        localCurrencyCode
                                    )}
                                </span>
                            )}
                            <p className="text-label-l text-foreground-primary">{copy.whatItCostsYou}</p>
                            {hideCardComparison ? (
                                <BrazilPixCost result={result} copy={copy} />
                            ) : (
                                <ArgentinaComparison
                                    result={result}
                                    live={isLiveComparison}
                                    assumedFeePct={fee}
                                    copy={copy}
                                />
                            )}
                        </div>

                        <div className="mt-4">
                            <StarLpCta ground="white" qrPlacement="hero" className="w-full">
                                {copy.ctaLabel} <Icon name="arrow-up-right" size={24} />
                            </StarLpCta>
                        </div>

                        <div className="mt-4 text-body-xs text-foreground-secondary">
                            {hideCardComparison ? (
                                <>
                                    <p>{isLive ? copy.brlFooterLive : copy.brlFooterFallback}</p>
                                    <p>{copy.footerCheckApp}</p>
                                </>
                            ) : isLiveComparison ? (
                                <>
                                    <p>{copy.arsFooterLive}</p>
                                    <p>{copy.footerCheckApp}</p>
                                </>
                            ) : (
                                <>
                                    <p>{copy.arsFooterFallback(isLive, gap, fee)}</p>
                                    <p>{copy.footerCheckApp}</p>
                                </>
                            )}
                        </div>
                    </Card>
                }
            />
            <nav aria-label={copy.navAriaLabel} className="flex flex-wrap justify-center gap-x-6 gap-y-8 px-4 pt-8">
                <LinkButton href={props.qrPageHref} icon>
                    {copy.qrGuideLabel}
                </LinkButton>
                <LinkButton href={props.guideHref} icon>
                    {copy.travelerGuideLabel}
                </LinkButton>
            </nav>
        </>
    )
}
