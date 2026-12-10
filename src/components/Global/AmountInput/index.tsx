'use client'

import { formatTokenAmount, isAmbiguousAmountText, otherCurrencyInAmountText } from '@/utils/general.utils'
import { FieldError } from '@/components/0_Bruddle/FieldError'
import { formatAmountNumber, formatFiniteDisplay } from '@/utils/currency'
import { convertDecimalAmount } from '@/lib/money'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon as IconComponent } from '@/components/Global/Icons/Icon'
import Loading from '@/components/Global/Loading'
import { Slider } from '../Slider'
import { DeviceType, useDeviceType } from '@/hooks/useGetDeviceType'
import { useTranslations } from 'next-intl'
import { finiteAmountText } from '@/utils/amount-param'
import { decimalCommaLocale, readDecimalCommaEdit, toDecimalCommaText, type DecimalMark } from '@/utils/amount-notation'

// State is raw decimal text (finiteAmountText). Localized labels never enter arithmetic.

interface AmountInputProps {
    className?: string
    initialAmount?: string
    initialDenomination?: string
    onSubmit?: () => void
    setPrimaryAmount: (value: string) => void
    setSecondaryAmount?: (value: string) => void
    setDisplayedAmount?: (value: string) => void
    onBlur?: () => void
    disabled?: boolean
    primaryDenomination?: { symbol: string; price: number; decimals: number }
    secondaryDenomination?: { symbol: string; price: number; decimals: number }
    /**
     * Round the conversion INTO the secondary denomination up, not down. Set it
     * where the secondary is the USD that pays a local amount the user typed:
     * the server rounds that charge up to the cent, so a floored line showed
     * one cent less than the review (TASK-23054).
     */
    roundSecondaryUp?: boolean
    /** The price for the amount on screen is still being quoted: the conversion line loads, never an older amount's figure. */
    conversionPending?: boolean
    setCurrentDenomination?: (denomination: string) => void
    walletBalance?: string
    /**
     * Exact amount, in the primary denomination, that tapping the balance row
     * fills in. Omit to keep the balance row plain text.
     */
    balanceFillAmount?: number
    /** Called with the amount actually filled when the balance row is tapped. */
    onBalanceFilled?: (value: string) => void
    /** A new value fills the balance as a tap on the balance row does (withdraw's "Withdraw $X", TASK-25467). */
    fillBalanceRequest?: number
    /** Called with the denomination symbol the user types in; a balance fill,
     *  a currency toggle or an `initialAmount` sync does not call it. */
    onAmountTyped?: (denomination: string) => void
    hideCurrencyToggle?: boolean
    hideBalance?: boolean
    infoContent?: React.ReactNode

    showSlider?: boolean
    maxAmount?: number
    amountCollected?: number
    defaultSliderValue?: number
    defaultSliderSuggestedAmount?: number
}

// text-heading-big-input is 52px; 16px is the floor below which ios zooms the field
const MAX_AMOUNT_FONT_PX = 52
const MIN_AMOUNT_FONT_PX = 16

const AmountInput = ({
    className,
    initialAmount,
    initialDenomination,
    onSubmit,
    setPrimaryAmount,
    setSecondaryAmount,
    setDisplayedAmount,
    onBlur,
    disabled,
    primaryDenomination = { symbol: '$', price: 1, decimals: 2 },
    secondaryDenomination,
    roundSecondaryUp = false,
    conversionPending = false,
    setCurrentDenomination,
    walletBalance,
    balanceFillAmount,
    onBalanceFilled,
    fillBalanceRequest,
    onAmountTyped,
    hideCurrencyToggle,
    hideBalance,
    infoContent,

    showSlider = false,
    maxAmount,
    amountCollected = 0,
    defaultSliderValue,
    defaultSliderSuggestedAmount,
}: AmountInputProps) => {
    const t = useTranslations('global')
    const [isFocused, setIsFocused] = useState(false)
    // an amount typed or pasted in another currency is refused, and this says which currency the field holds
    const [otherCurrency, setOtherCurrency] = useState<{ sign: string; currency: string } | null>(null)
    const otherCurrencyErrorId = useId()
    const { deviceType } = useDeviceType()
    // Only autofocus on desktop (WEB), not on mobile devices (IOS/ANDROID)
    const shouldAutoFocus = deviceType === DeviceType.WEB
    const showConversion = !hideCurrencyToggle && !!secondaryDenomination
    const initialSymbol =
        initialDenomination &&
        (initialDenomination === primaryDenomination.symbol || initialDenomination === secondaryDenomination?.symbol)
            ? initialDenomination
            : primaryDenomination.symbol

    // Store display value for input field (what user sees when typing)
    const [displayValue, setDisplayValue] = useState<string>(finiteAmountText(initialAmount))
    // the decimal mark a decimal-comma field shows: a dot the user typed stays a dot (readDecimalCommaEdit)
    const [decimalMark, setDecimalMark] = useState<DecimalMark>(',')
    const [exactAmount, setExactAmount] = useState(finiteAmountText(initialAmount))
    // Anchor intent in the denomination last edited by the payer. A toggle is
    // presentation, not a new source amount: repeating rates cannot be stored
    // as a finite decimal and converted back without losing a minor unit.
    const [exactSymbol, setExactSymbol] = useState(initialSymbol)
    // Use initialDenomination if provided and valid, otherwise default to primaryDenomination
    const [displaySymbol, setDisplaySymbol] = useState<string>(() => {
        if (initialDenomination) {
            // Check if initialDenomination matches primary or secondary
            if (initialDenomination === primaryDenomination.symbol) {
                return primaryDenomination.symbol
            }
            if (secondaryDenomination && initialDenomination === secondaryDenomination.symbol) {
                return secondaryDenomination.symbol
            }
        }
        return primaryDenomination.symbol
    })

    // Track when user is actively editing to prevent feedback loops from initialAmount sync
    const isEditingRef = useRef(false)
    // The suggestion's own state, see the suggestion effect below
    const lastSuggestionRef = useRef<string | null>(null)
    const suggestionArmedRef = useRef(false)

    // A positive conversion can display as zero at the currency precision.
    const hasValue = Number(exactAmount) > 0

    // Sync displayValue with initialAmount changes (e.g. when charge is fetched)
    // Skip sync if user is actively editing to prevent overwriting their input
    // Deliberately keyed on initialAmount alone: displayValue is what this writes,
    // so depending on it would re-run the sync on every keystroke.
    useEffect(() => {
        if (initialAmount && initialAmount !== displayValue && !isEditingRef.current) {
            const rawAmount = finiteAmountText(initialAmount)
            setDisplayValue(rawAmount)
            setDecimalMark(',')
            setExactAmount(rawAmount)
            setExactSymbol(displaySymbol)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialAmount])

    // Keyed on the fields rather than the objects: primaryDenomination has an
    // object-literal default, so depending on prop identity would rebuild this
    // every render and defeat every memo below that reads a price out of it.
    const denominations = useMemo(() => {
        const map: Record<string, { symbol: string; price: number; decimals: number }> = {
            [primaryDenomination.symbol]: primaryDenomination,
        }
        if (secondaryDenomination) {
            map[secondaryDenomination.symbol] = secondaryDenomination
        }
        return map
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        primaryDenomination.symbol,
        primaryDenomination.price,
        primaryDenomination.decimals,
        secondaryDenomination?.symbol,
        secondaryDenomination?.price,
        secondaryDenomination?.decimals,
    ])

    const alternativeDisplaySymbol = useMemo(() => {
        return Object.keys(denominations).find((key) => key !== displaySymbol) ?? ''
    }, [displaySymbol, denominations])

    // Notifies the parent when the denomination toggles. setCurrentDenomination is an
    // optional prop, so its identity is the parent's to control — including it would
    // re-fire this on every parent render that passes a fresh arrow.
    useEffect(() => {
        if (setCurrentDenomination) {
            setCurrentDenomination(displaySymbol)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [displaySymbol])

    // Retain exact raw conversion precision across toggles, even when the
    // displayed denomination rounds to zero. Round only the emitted/displayed
    // value, never the canonical amount used for the return conversion.
    const rawAlternativeAmount = useMemo(() => {
        if (!alternativeDisplaySymbol) return null
        return convertDecimalAmount(
            exactAmount || '0',
            denominations[alternativeDisplaySymbol]?.price,
            denominations[exactSymbol]?.price,
            denominations[alternativeDisplaySymbol]?.decimals ?? 6,
            roundSecondaryUp && alternativeDisplaySymbol === secondaryDenomination?.symbol
        )
    }, [
        exactAmount,
        exactSymbol,
        denominations,
        alternativeDisplaySymbol,
        roundSecondaryUp,
        secondaryDenomination?.symbol,
    ])

    const shownValue =
        displaySymbol === exactSymbol
            ? displayValue
            : (convertDecimalAmount(
                  exactAmount || '0',
                  denominations[displaySymbol]?.price,
                  denominations[exactSymbol]?.price,
                  denominations[displaySymbol]?.decimals ?? 6,
                  roundSecondaryUp && displaySymbol === secondaryDenomination?.symbol
              ) ?? '')

    // Local fiat shows and reads the local way ("ARS 15.000,50"); state stays raw decimal text
    const commaLocale = decimalCommaLocale(displaySymbol)
    const fieldText = commaLocale
        ? toDecimalCommaText(shownValue, displaySymbol === exactSymbol ? decimalMark : ',')
        : shownValue

    const alternativeDisplayValue = useMemo(() => {
        if (rawAlternativeAmount === null) return '—'
        return formatFiniteDisplay(rawAlternativeAmount, decimalCommaLocale(alternativeDisplaySymbol) ?? 'en-US', {
            maximumFractionDigits: denominations[alternativeDisplaySymbol]?.decimals ?? 6,
        })
    }, [rawAlternativeAmount, denominations, alternativeDisplaySymbol])

    // A cent-denominated line reads like every other amount: "0.10", "11", never
    // "0.1" (design.md, copy). A finer denomination keeps its own digits.
    const conversionLabel =
        denominations[alternativeDisplaySymbol]?.decimals === 2
            ? rawAlternativeAmount === null
                ? '—'
                : formatAmountNumber(rawAlternativeAmount, 2, 2, decimalCommaLocale(alternativeDisplaySymbol))
            : alternativeDisplayValue

    // primaryDenomination.symbol is included: it decides which consumer gets the
    // display value vs the converted one, so a stale read here reports the amounts
    // the wrong way round. The setPrimary/Secondary/DisplayedAmount props are left
    // out — they are the parent's identity, and including them re-fires this on
    // every parent render. For the same reason the denominations are read through
    // the field-keyed memo, never the secondaryDenomination prop: callers pass an
    // object literal, and a report on every render made each render write the
    // URL when the setter is a URL state — which in Next.js discards a navigation
    // in flight (TASK-23054: withdraw Continue on a EUR amount did nothing).
    useEffect(() => {
        const isPrimaryDenomination = displaySymbol === primaryDenomination.symbol
        // Strip commas before passing to consumers - they expect raw numeric strings
        const rawDisplayValue = shownValue === '.' ? '' : shownValue
        // Don't output "0.00" when there's no actual value - keep it empty to avoid feedback loops
        const rawAlternativeValue = hasValue ? (rawAlternativeAmount ?? '') : ''

        // Always call setDisplayedAmount with the currently displayed value
        setDisplayedAmount?.(rawDisplayValue)

        if (isPrimaryDenomination) {
            setPrimaryAmount(rawDisplayValue)
            setSecondaryAmount?.(rawAlternativeValue)
        } else {
            setPrimaryAmount(rawAlternativeValue)
            setSecondaryAmount?.(rawDisplayValue)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        displayValue,
        shownValue,
        rawAlternativeAmount,
        alternativeDisplayValue,
        alternativeDisplaySymbol,
        displaySymbol,
        denominations,
        hasValue,
        primaryDenomination.symbol,
    ])

    const onSliderValueChange = useCallback(
        (value: number[]) => {
            if (maxAmount && Number.isFinite(maxAmount) && Number.isFinite(value[0])) {
                isEditingRef.current = true
                const selectedPercentage = value[0]
                let selectedAmount = (selectedPercentage / 100) * maxAmount

                // Only snap to exact remaining amount when user selects the 33.33% magnetic snap point
                // This ensures equal splits fill the pot exactly to 100%
                const SNAP_POINT_TOLERANCE = 0.5 // percentage points - allows magnetic snapping
                const COMPLETION_THRESHOLD = 0.98 // 98% - if 33.33% would nearly complete pot
                const EQUAL_SPLIT_PERCENTAGE = 100 / 3 // 33.333...%

                const isAt33SnapPoint = Math.abs(selectedPercentage - EQUAL_SPLIT_PERCENTAGE) < SNAP_POINT_TOLERANCE
                if (isAt33SnapPoint && amountCollected > 0) {
                    const remainingAmount = maxAmount - amountCollected
                    // Only snap if there's remaining amount and 33.33% would nearly complete the pot
                    if (remainingAmount > 0 && selectedAmount >= remainingAmount * COMPLETION_THRESHOLD) {
                        selectedAmount = remainingAmount
                    }
                }

                if (!Number.isFinite(selectedAmount)) return
                const selectedAmountStr = parseFloat(selectedAmount.toFixed(4)).toString()
                const formattedAmount = formatTokenAmount(
                    selectedAmountStr,
                    denominations[displaySymbol]?.decimals,
                    true
                )
                if (formattedAmount && finiteAmountText(formattedAmount)) {
                    suggestionArmedRef.current = false
                    setDisplayValue(formattedAmount)
                    setDecimalMark(',')
                    setExactAmount(formattedAmount)
                    setExactSymbol(displaySymbol)
                }
            }
        },
        [maxAmount, amountCollected, denominations, displaySymbol]
    )

    // The suggestion fills the field only while the field holds nothing of the
    // payer's: it is empty and untouched, or it still shows the last suggestion
    // and nobody typed, slid or filled it (isEditingRef), or the payer emptied
    // it (suggestionArmedRef). An amount the field mounted with is the payer's
    // too: a flow passes it back as initialAmount when the view remounts. The
    // suggestion used to overwrite whatever was there, so a typed $33.05 became
    // a $58.51 charge once the remainder moved (TASK-23856).
    //
    // Empty means no text at all: a typed "0." holds no value but is the
    // payer's. The armed ref is separate from isEditingRef on purpose: clearing
    // isEditingRef would re-arm the initialAmount sync that the currency toggle
    // keeps off.
    // Keyed on the suggestion alone: the field state it reads must not re-run
    // it on every keystroke.
    useEffect(() => {
        if (!defaultSliderSuggestedAmount || !Number.isFinite(defaultSliderSuggestedAmount)) return
        const isUntouchedEmpty = displayValue === '' && !isEditingRef.current
        const holdsOnlySuggestion = !isEditingRef.current && displayValue === lastSuggestionRef.current
        if (!isUntouchedEmpty && !holdsOnlySuggestion && !suggestionArmedRef.current) return
        const formattedAmount = formatTokenAmount(defaultSliderSuggestedAmount.toString(), 2, true)
        if (formattedAmount && finiteAmountText(formattedAmount)) {
            // an emptied field takes this one suggestion; typing again owns it
            suggestionArmedRef.current = false
            lastSuggestionRef.current = formattedAmount
            setDisplayValue(formattedAmount)
            setDecimalMark(',')
            setExactAmount(formattedAmount)
            setExactSymbol(displaySymbol)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [defaultSliderSuggestedAmount])

    // What tapping the balance row fills in, or undefined when the row stays
    // plain text. Computed from the number the parent validates against, never
    // parsed back out of the label. Floored to the 2 decimals the balance label
    // shows — that label truncates too (formatNumberForDisplay, roundingMode
    // 'trunc'), so the filled amount and the number under the user's thumb
    // always agree, and neither can claim more than the wallet holds. Anything
    // finer than a cent stays behind on purpose (TASK-21899).
    const fillValue = useMemo(() => {
        if (disabled || !balanceFillAmount || balanceFillAmount <= 0) return undefined
        // The amount is denominated in the primary unit, so it must not be
        // filled into a field the user toggled to the secondary one.
        if (displaySymbol !== primaryDenomination.symbol) return undefined
        // A denomination coarser than cents still wins — filling 10.12 into a
        // whole-number field would show an amount it can't hold.
        const decimals = Math.min(2, denominations[displaySymbol]?.decimals ?? 2)
        // forInput slices the fraction instead of rounding it, so this floors.
        const formatted = formatTokenAmount(String(balanceFillAmount), decimals, true)
        // Anything the field can't express — a balance under a cent, or a
        // magnitude String() writes in exponential notation — formats to "0"/"".
        // Leave the row inert rather than offering an amount that can't be used.
        return formatted && Number(formatted) ? formatted : undefined
    }, [disabled, balanceFillAmount, displaySymbol, primaryDenomination.symbol, denominations])

    const fillBalance = useCallback(() => {
        if (!fillValue) return
        isEditingRef.current = true
        suggestionArmedRef.current = false
        setDisplayValue(fillValue)
        setDecimalMark(',')
        setExactAmount(fillValue)
        setExactSymbol(displaySymbol)
        // Reported separately from setPrimaryAmount, which cannot tell a filled
        // amount from a typed one — the withdraw screen needs that distinction
        // to know the user asked for "everything".
        onBalanceFilled?.(fillValue)
    }, [fillValue, onBalanceFilled, displaySymbol])
    // keyed on the request alone: a fill runs once per tap, never again when the balance moves, and a
    // field mounted after a tap (back from the review) keeps the amount it is given
    const handledFillRequest = useRef(fillBalanceRequest)
    useEffect(() => {
        if (fillBalanceRequest === handledFillRequest.current) return
        handledFillRequest.current = fillBalanceRequest
        fillBalance()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fillBalanceRequest])

    const inputRef = useRef<HTMLInputElement>(null)
    const amountRowRef = useRef<HTMLDivElement>(null)
    const symbolRef = useRef<HTMLLabelElement>(null)
    const measureCanvasRef = useRef<HTMLCanvasElement | null>(null)
    const [amountFontSize, setAmountFontSize] = useState(MAX_AMOUNT_FONT_PX)
    // Keep the entire amount visible on small phones, with room for the exchange action.
    // The width below still grows with the text; a very large amount can scroll inside
    // the input rather than pushing the card beyond its border.
    // layout effect so a prefilled amount (qr pay) never paints at full size first
    useLayoutEffect(() => {
        const row = amountRowRef.current
        const symbol = symbolRef.current
        const input = inputRef.current
        // jsdom has no canvas, so tests keep the token size
        if (!row || !symbol || !input || typeof ResizeObserver === 'undefined' || process.env.NODE_ENV === 'test')
            return
        let active = true
        const resize = () => {
            if (!active) return
            measureCanvasRef.current ??= document.createElement('canvas')
            const context = measureCanvasRef.current.getContext('2d')
            if (!context) return
            const available = row.clientWidth - symbol.offsetWidth - 12
            context.font = `700 ${MAX_AMOUNT_FONT_PX}px ${getComputedStyle(input).fontFamily}`
            const textWidth = context.measureText(fieldText || input.placeholder).width
            setAmountFontSize(
                Math.max(
                    MIN_AMOUNT_FONT_PX,
                    Math.min(MAX_AMOUNT_FONT_PX, (MAX_AMOUNT_FONT_PX * available) / (textWidth + 8))
                )
            )
        }
        resize()
        // the first measure can run on the fallback font; measure again once the web font is in
        document.fonts?.ready.then(resize)
        const observer = new ResizeObserver(resize)
        observer.observe(row)
        return () => {
            active = false
            observer.disconnect()
        }
    }, [fieldText, displaySymbol, showConversion])
    // set input width based on display value length
    // add extra space for decimal numbers to prevent cutoff
    useEffect(() => {
        if (inputRef.current) {
            const length = fieldText.length
            // add 0.6ch extra width to prevent cutoff, minimum 4ch
            const width = length ? `${length + 0.6}ch` : '4ch'
            inputRef.current.style.width = width
        }
    }, [fieldText])

    // Autofocus the amount field on mount (desktop only). Done explicitly via the
    // ref instead of React's `autoFocus` prop, which only fires at the exact moment
    // of mount and silently no-ops when the input mounts after a client-side
    // navigation/step transition (the add-money amount screen regressed this way).
    useEffect(() => {
        if (shouldAutoFocus) inputRef.current?.focus()
    }, [shouldAutoFocus])

    return (
        <form
            // usage board 17788:19201 (ruling 20, supersedes the borderless
            // 17360:4451 read): the amount container is a bordered box —
            // 1px border-default, L/16 padding, square corners. The dead
            // dark: variant and disabled-text fixes from the earlier pass stay.
            // DS input state pattern (design.md names AmountInput as a ring
            // carrier): 3px blue ring replaces the border on focus; base
            // outline-color stops the black->blue flash
            className={`relative cursor-text border ${otherCurrency ? 'border-border-error' : 'border-border-default'} bg-background-default p-4 outline-action-focus focus-within:border-transparent focus-within:outline-[3px] focus-within:outline-action-focus focus-within:outline-solid ${className}`}
            action=""
            onClick={() => inputRef.current?.focus()}
        >
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-2">
                <div
                    className={`grid w-full min-w-0 items-center gap-x-2 ${showConversion ? 'grid-cols-[2rem_minmax(0,1fr)_2rem]' : 'grid-cols-1'}`}
                >
                    {/* the empty first column mirrors the swap so the amount stays centred on the card */}
                    <div
                        ref={amountRowRef}
                        className={`flex w-full min-w-0 items-center justify-center gap-1 font-bold ${showConversion ? 'col-start-2 row-start-1' : ''}`}
                    >
                        <label
                            ref={symbolRef}
                            className={`text-heading-xs ${displayValue ? 'text-foreground-primary' : 'text-foreground-secondary'}`}
                        >
                            {displaySymbol}
                        </label>

                        {/* Input with fake caret */}
                        <div className="relative min-w-0">
                            <input
                                // h-16, not h-12: text-heading-big-input is 52px on a 64px line box, so a
                                // 48px input clipped the digits at the baseline
                                className={`h-16 max-w-full bg-transparent text-heading-big-input text-foreground-primary caret-action-primary transition-colors outline-none placeholder:text-foreground-secondary disabled:text-foreground-secondary disabled:opacity-100 disabled:[-webkit-text-fill-color:var(--color-foreground-secondary)]`}
                                style={{ fontSize: amountFontSize }}
                                placeholder={commaLocale ? '0,00' : '0.00'}
                                onChange={(e) => {
                                    const other = otherCurrencyInAmountText(e.target.value, displaySymbol)
                                    setOtherCurrency(other)
                                    if (other) {
                                        // the amount before it was meant to be replaced: keeping it would let Send
                                        // or Enter go on with it while the field says the paste was refused
                                        isEditingRef.current = true
                                        setDisplayValue('')
                                        setDecimalMark(',')
                                        setExactAmount('')
                                        setExactSymbol(displaySymbol)
                                        return
                                    }
                                    const local = commaLocale
                                        ? readDecimalCommaEdit(fieldText, e.target.value, decimalMark)
                                        : null
                                    let value = local ? local.text : e.target.value
                                    // a digit typed after a point the field already shows is not
                                    // ambiguous: "1.23" then "4" is 1.234 to someone who sees the point
                                    const typedAfterPoint =
                                        shownValue.includes('.') &&
                                        value.length === shownValue.length + 1 &&
                                        value.startsWith(shownValue)
                                    // a decimal-comma field has one reading of "15.000": fifteen thousand
                                    if (!commaLocale && !typedAfterPoint && isAmbiguousAmountText(value)) return
                                    const maxDecimals = denominations[displaySymbol].decimals
                                    const formattedAmount = formatTokenAmount(value, maxDecimals, true)
                                    if (formattedAmount !== undefined) {
                                        value = formattedAmount === '.' ? '.' : finiteAmountText(formattedAmount)
                                    }
                                    // text the parser rejects leaves the field, and who owns it, as it
                                    // was: one stray letter used to wipe the whole amount (TASK-23499)
                                    if (value === '' && e.target.value.trim() !== '') return
                                    isEditingRef.current = true
                                    if (value === shownValue) return
                                    onAmountTyped?.(displaySymbol)
                                    // a payer who emptied the field takes the next suggestion
                                    suggestionArmedRef.current = value === ''
                                    setDisplayValue(value)
                                    setDecimalMark(local?.mark ?? ',')
                                    setExactAmount(value === '.' ? '' : value)
                                    setExactSymbol(displaySymbol)
                                }}
                                ref={inputRef}
                                data-testid="amount-input"
                                aria-invalid={otherCurrency ? true : undefined}
                                aria-describedby={otherCurrency ? otherCurrencyErrorId : undefined}
                                inputMode="decimal"
                                type="text"
                                value={fieldText}
                                autoComplete="off"
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault()
                                        if (onSubmit) onSubmit()
                                    }
                                }}
                                onFocus={() => setIsFocused(true)}
                                onBlur={() => {
                                    setIsFocused(false)
                                    if (onBlur) onBlur()
                                }}
                                disabled={disabled}
                            />
                            {/* Fake blinking caret shown when not focused and input is empty */}
                            {!isFocused && !displayValue && (
                                <div className="pointer-events-none absolute top-1/2 left-0 h-16 w-[1px] -translate-y-1/2 animate-blink bg-action-primary" />
                            )}
                        </div>
                    </div>

                    {/* Amount and exchange share the same grid column; the swap has its own. */}
                    {/* Conversion */}
                    {showConversion &&
                        (conversionPending ? (
                            <div className="col-start-2 row-start-2 flex justify-center">
                                <Loading />
                            </div>
                        ) : (
                            <label
                                className={`col-start-2 row-start-2 min-w-0 text-center text-heading-card ${!Number(rawAlternativeAmount) ? 'text-foreground-secondary' : ''}`}
                            >
                                ≈ {alternativeDisplaySymbol} {conversionLabel}{' '}
                            </label>
                        ))}
                    {showConversion && (
                        <button
                            type="button"
                            aria-label={t('amountInput.switchCurrency')}
                            disabled={disabled || conversionPending || rawAlternativeAmount === null}
                            className="col-start-3 row-span-2 row-start-1 cursor-pointer transition-opacity duration-instant focus-visible:outline-[3px] focus-visible:outline-action-focus active:opacity-60"
                            onClick={(e) => {
                                e.preventDefault()
                                // keep editing state true - user is interacting, prevent sync from initialAmount
                                // that could cause feedback loops with async URL state updates
                                isEditingRef.current = true
                                // If no meaningful value entered, just switch symbol and keep empty
                                if (!hasValue) {
                                    setDisplayValue('')
                                    setDecimalMark(',')
                                    setExactAmount('')
                                    setExactSymbol(alternativeDisplaySymbol)
                                    setDisplaySymbol(alternativeDisplaySymbol)
                                    return
                                }
                                if (rawAlternativeAmount === null) return
                                setDisplayValue(rawAlternativeAmount ?? '')
                                setDecimalMark(',')
                                setDisplaySymbol(alternativeDisplaySymbol)
                            }}
                        >
                            <IconComponent
                                name="arrow-exchange"
                                className="rotate-90 cursor-pointer"
                                width={32}
                                height={32}
                            />
                        </button>
                    )}
                </div>

                {/* Balance */}
                {walletBalance &&
                    !hideBalance &&
                    (() => {
                        // A symbol sits against the number ($10.12), an ISO code
                        // takes a space (USD 10.12) — the CLDR rule for en-US,
                        // which is how the amount itself is formatted.
                        const balanceAmount = `${secondaryDenomination ? 'USD ' : '$'}${walletBalance}`
                        if (!fillValue) {
                            return (
                                <div className="text-center text-foreground-secondary">
                                    {`${t('amountInput.balance')} ${balanceAmount}`}
                                </div>
                            )
                        }
                        // Only the amount is the action — "Balance:" stays a label,
                        // so the underline marks exactly what the tap fills in.
                        return (
                            <div className="flex items-center justify-center gap-1 text-foreground-secondary">
                                <span>{t('amountInput.balance')}</span>
                                <button
                                    type="button"
                                    // The form wrapper focuses the amount field on any
                                    // click inside it. Let this one bubble and the mobile
                                    // keyboard opens over the CTA the user is heading for.
                                    onClick={(e) => {
                                        e.stopPropagation()
                                        fillBalance()
                                    }}
                                    aria-label={t('amountInput.useFullBalance', { balance: balanceAmount })}
                                    className="min-h-11 min-w-11 px-1 underline underline-offset-4 focus-visible:outline-[3px] focus-visible:outline-action-focus"
                                >
                                    {balanceAmount}
                                </button>
                            </div>
                        )
                    })()}
                {otherCurrency && (
                    <FieldError id={otherCurrencyErrorId} data-testid="amount-input-other-currency">
                        {t('amountInput.otherCurrency', otherCurrency)}
                    </FieldError>
                )}
            </div>
            {infoContent}
            {showSlider && !!maxAmount && Number.isFinite(maxAmount) && maxAmount > 0 && (
                <div className="mt-2 h-14">
                    <Slider
                        onValueChange={onSliderValueChange}
                        value={[Math.min(120, (Number(exactAmount) / maxAmount) * 100)]}
                        defaultValue={[defaultSliderValue ? defaultSliderValue : 100]}
                    />
                </div>
            )}
        </form>
    )
}

export default AmountInput
