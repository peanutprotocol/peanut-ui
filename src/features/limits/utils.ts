'use client'

import type { LimitsProvider, MantecaLimit, MonthlyRoom, UserLimitsResponse } from '@/interfaces/interfaces'
import type { CapabilityRoute, ProviderCode, RailOperation } from '@/types/capabilities'
import { findPixRoute } from '@/features/pix/pixRoute.utils'
import { SYMBOLS_BY_CURRENCY_CODE } from '@/constants/currency-symbols.consts'
import { getCurrencyFlagUrl } from '@/constants/countryCurrencyMapping'
import { decimalCommaLocale } from '@/utils/amount-notation'
import { formatAmountNumber } from '@/utils/currency'
import { formatExtendedNumber } from '@/utils/general.utils'

export type LimitFlowType = 'onramp' | 'offramp' | 'qr-payment'

export type LimitValidationResult = {
    isBlocking: boolean
    isWarning: boolean
    remainingLimit: number | null
    totalLimit: number | null
    message: string | null
    daysUntilReset: number | null
    // currency the limit is denominated in (may differ from transaction currency)
    // e.g. foreign qr users have USD limits even when paying in ARS
    limitCurrency: LimitCurrency | null
    // which cap window produced the warning/block; keeps yearly caps from reading as "per transaction"
    limitWindow?: 'per-transaction' | 'monthly' | 'yearly'
}

/** Manteca reports effectively unlimited corporate/unrestricted caps around ~1e22. */
export const MANTECA_UNLIMITED_THRESHOLD = 1e20

export function isBrazilExchangeCountry(exchangeCountry: string): boolean {
    const upper = exchangeCountry.toUpperCase()
    return upper === 'BRA' || upper === 'BRAZIL' || upper === 'BR'
}

/** Floor a positive limit to at most 2 decimals so the UI never overstates available room. */
export function floorLimitToTwoDecimals(raw: string, numericValue: number): number {
    if (!Number.isFinite(numericValue) || numericValue <= 0) return 0
    const trimmed = raw.trim()
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
        const [intPart, fracPart = ''] = trimmed.split('.')
        const truncated = fracPart ? `${intPart}.${fracPart.slice(0, 2)}` : intPart
        return parseFloat(truncated)
    }
    return numericValue >= 1e13 ? numericValue : Math.floor(numericValue * 100 + 1e-9) / 100
}

/**
 * Find the Manteca EXCHANGE limit row that governs a currency.
 * Argentina returns `asset: 'ARS'`; Brazil returns `asset: 'USDT'` (or legacy `'BRL'`).
 */
export function findMantecaLimitForCurrency(
    mantecaLimits: readonly MantecaLimit[] | null | undefined,
    currency: LimitCurrency
): MantecaLimit | null {
    if (!mantecaLimits || mantecaLimits.length === 0) return null
    const exactMatch = mantecaLimits.find((limit) => limit.asset.toUpperCase() === currency)
    if (exactMatch) return exactMatch
    if (currency === 'BRL') {
        return (
            mantecaLimits.find(
                (limit) => limit.asset.toUpperCase() === 'USDT' && isBrazilExchangeCountry(limit.exchangeCountry)
            ) ?? null
        )
    }
    return null
}

// ux copy constants
export const LIMITS_COPY = {
    BLOCKING_TITLE: 'This amount exceeds the limit',
    WARNING_TITLE: 'Close to the limit',
    SUPPORT_MESSAGE: 'Hi, I would like to increase my payment limits.',
} as const

// utility functions - used across the limits feature

/** The Pix operation a limits check stands for. */
const PIX_OPERATION: Record<LimitFlowType, RailOperation> = {
    onramp: 'deposit',
    offramp: 'withdraw',
    'qr-payment': 'pay',
}

/**
 * Whose limits apply to a BRL operation: the provider the API's PIX_BR route for that operation names
 * (api `routing/route-for.ts`). Null for any other currency, or when the API sent no such route; the
 * caller then keeps the rules it had.
 */
export function brlLimitsProvider(
    routes: CapabilityRoute[] | undefined,
    flowType: LimitFlowType,
    currency: LimitCurrency
): ProviderCode | null {
    if (currency !== 'BRL') return null
    return (findPixRoute(routes, PIX_OPERATION[flowType])?.provider as ProviderCode | undefined) ?? null
}

/**
 * Whether a provider's limits are unknown right now: the API lists it in `unavailable` (the user holds
 * it, and its read failed). That is "not available right now", never "no limit". A null limit whose
 * provider is not listed means the user has no limits there (a Manteca QR pool rail alone has none).
 */
export function limitsUnavailable(limits: UserLimitsResponse | null, provider: LimitsProvider): boolean {
    return !!limits?.unavailable?.includes(provider)
}

const BRL_OPERATIONS: readonly RailOperation[] = ['deposit', 'withdraw', 'pay']

/** Which of the payout operations (withdraw, pay) a provider serves, for a limit row's label. */
export function payoutOperations(operations: readonly RailOperation[]): 'both' | 'withdraw' | 'pay' | null {
    const withdraws = operations.includes('withdraw')
    const pays = operations.includes('pay')
    if (withdraws && pays) return 'both'
    return withdraws ? 'withdraw' : pays ? 'pay' : null
}

/**
 * The BRL operations a provider serves for this user, each read from its own Pix route: inside Avenia's
 * Pix gate and outside its QR gate, Avenia serves the deposit and the withdrawal while Manteca still
 * serves the QR payment.
 */
export function brlOperationsServedBy(routes: CapabilityRoute[] | undefined, provider: ProviderCode): RailOperation[] {
    return BRL_OPERATIONS.filter((operation) => findPixRoute(routes, operation)?.provider === provider)
}

/** Whether Manteca's BRL limit applies to anything the user does: a Pix route names Manteca, or none names Avenia. */
export function mantecaBrlLimitApplies(routes: CapabilityRoute[] | undefined): boolean {
    return brlOperationsServedBy(routes, 'manteca').length > 0 || brlOperationsServedBy(routes, 'avenia').length === 0
}

/**
 * A USD amount checked against one direction of a provider's monthly room (API-CONTRACT-M5 §5). The
 * room says only what is left, not the month's total, so the check blocks and never warns. A room
 * whose USD figure is unknown checks nothing: the API's own limit refusal still holds.
 */
export function monthlyRoomValidation(
    room: MonthlyRoom,
    amountUsd: number,
    daysUntilReset: number
): LimitValidationResult {
    const usdLeft = room.blocked ? 0 : room.usdLeft === null ? null : parseFloat(room.usdLeft)
    const base = {
        isWarning: false,
        totalLimit: null,
        daysUntilReset,
        limitCurrency: 'USD' as const,
    }
    if (usdLeft === null || isNaN(usdLeft)) {
        return {
            ...base,
            isBlocking: false,
            remainingLimit: null,
            message: null,
            daysUntilReset: null,
            limitCurrency: null,
        }
    }
    if (room.blocked || amountUsd > usdLeft) {
        return {
            ...base,
            isBlocking: true,
            remainingLimit: usdLeft,
            message: `Amount exceeds your remaining limit of $${formatExtendedNumber(usdLeft)}`,
        }
    }
    return { ...base, isBlocking: false, remainingLimit: usdLeft, message: null }
}

/**
 * maps a currency string to a valid limit currency type
 * defaults to USD for unsupported currencies
 */
export type LimitCurrency = 'ARS' | 'BRL' | 'USD'

export function mapToLimitCurrency(currency?: string): LimitCurrency {
    const upper = currency?.toUpperCase()
    if (upper === 'ARS' || upper === 'BRL') return upper as LimitCurrency
    return 'USD'
}

/**
 * get currency symbol from currency code
 * uses centralized SYMBOLS_BY_CURRENCY_CODE
 */
export function getCurrencySymbol(currency: string): string {
    return SYMBOLS_BY_CURRENCY_CODE[currency.toUpperCase()] || currency.toUpperCase()
}

/**
 * get flag url from currency code
 * uses centralized getCurrencyFlagUrl from countryCurrencyMapping
 */
export function getFlagUrlForCurrency(currency: string): string | null {
    return getCurrencyFlagUrl(currency)
}

/**
 * A limit in full and never above the real one: "ARS 3M" for 2,996,540.25 names an amount that is then refused.
 */
function formatLimitAmount(amount: number, locale?: string): string {
    // an unreadable figure stays unreadable ("—"): the floor would turn it into 0
    return formatAmountNumber(
        Number.isFinite(amount) ? floorLimitToTwoDecimals(String(amount), amount) : amount,
        2,
        2,
        locale
    )
}

/**
 * format amount with currency symbol
 */
export function formatAmountWithCurrency(amount: number, currency: string): string {
    const symbol = getCurrencySymbol(currency)
    // add space for currency codes (length > 1), not for symbols like $ or €
    const separator = symbol.length > 1 && symbol === symbol.toUpperCase() ? ' ' : ''
    return `${symbol}${separator}${formatLimitAmount(amount)}`
}

// limits warning card helper - eliminates DRY violations
// generates props for LimitsWarningCard based on validation result

export interface LimitsWarningItem {
    text: string
    // discriminator + values so LimitsWarningCard can map items to translated
    // copy (this util can't call useTranslations; `text` is the English fallback)
    kind?: 'limit-amount' | 'reset-days'
    amount?: string
    days?: number
    flowType?: LimitFlowType
    perTransaction?: boolean
}

export interface LimitsWarningCardPropsResult {
    type: 'attention' | 'error'
    title: string
    titleKind: 'blocking' | 'attention'
    items: LimitsWarningItem[]
    showSupportLink: boolean
}

interface GetLimitsWarningCardPropsOptions {
    validation: LimitValidationResult & { isMantecaUser?: boolean }
    flowType: LimitFlowType
    currency?: string
}

/**
 * generates LimitsWarningCard props from validation result
 * centralizes the logic that was duplicated across 4+ files
 * uses validation.limitCurrency to show correct currency (e.g. USD for foreign qr limits)
 */
export function getLimitsWarningCardProps({
    validation,
    flowType,
    currency,
}: GetLimitsWarningCardPropsOptions): LimitsWarningCardPropsResult | null {
    // no warning needed if not blocking or warning
    if (!validation.isBlocking && !validation.isWarning) {
        return null
    }

    const items: LimitsWarningItem[] = []
    // use limitCurrency from validation (correct currency for the limit) or fallback to transaction currency
    const limitCurrency = validation.limitCurrency ?? currency ?? 'USD'
    const currencySymbol = getCurrencySymbol(limitCurrency)
    // `?? 0` here would state "you can add up to $0" when the remaining limit is
    // merely UNKNOWN — the same unknown-rendered-as-zero shape as the $0 balance
    // bug. Omit the sentence instead of inventing a figure.
    // written like the amount field above it, which uses a decimal comma for pesos and reais in every app language
    const formattedLimit =
        validation.remainingLimit == null
            ? null
            : formatLimitAmount(validation.remainingLimit, decimalCommaLocale(limitCurrency))
    const amountDisplay =
        formattedLimit === null
            ? null
            : currencySymbol === '$'
              ? `$${formattedLimit}`
              : `${currencySymbol} ${formattedLimit}`

    // a limit that resets is a period's room, whatever the flow; yearly caps omit both "per transaction" and monthly reset days
    const perTransaction = validation.limitWindow
        ? validation.limitWindow === 'per-transaction'
        : !validation.daysUntilReset
    const perTransactionSuffix = perTransaction ? ' per transaction' : ''
    let limitMessage = ''
    if (amountDisplay === null) {
        limitMessage = ''
    } else if (flowType === 'onramp') {
        limitMessage = `You can add up to ${amountDisplay}${perTransactionSuffix}`
    } else if (flowType === 'offramp') {
        limitMessage = `You can withdraw up to ${amountDisplay}${perTransactionSuffix}`
    } else {
        limitMessage = `You can pay up to ${amountDisplay}${perTransactionSuffix}`
    }

    // Skip the amount item entirely when the limit is unknown — no "$0" line.
    if (amountDisplay !== null) {
        items.push({ text: limitMessage, kind: 'limit-amount', amount: amountDisplay, flowType, perTransaction })
    }

    // add days until reset if applicable
    if (validation.daysUntilReset) {
        items.push({
            text: `Limit resets in ${validation.daysUntilReset} days.`,
            kind: 'reset-days',
            days: validation.daysUntilReset,
        })
    }

    return {
        type: validation.isBlocking ? 'error' : 'attention',
        title: validation.isBlocking ? LIMITS_COPY.BLOCKING_TITLE : LIMITS_COPY.WARNING_TITLE,
        titleKind: validation.isBlocking ? 'blocking' : 'attention',
        items,
        showSupportLink: validation.isMantecaUser ?? false,
    }
}

// ─── BR Limit Increase Eligibility ─────────────────────────────────────────

/** monthly limit threshold — Manteca returns BR limits denominated in USDT */
const BR_SELF_INCREASE_MONTHLY_LIMIT_USDT = 1000

/**
 * determines if the user is a Brazilian Manteca user eligible for
 * self-service limit increase (legacy users without document photos).
 * eligible = has BRL/USDT limits with monthly limit ≤ 1000 USDT AND active flow currency (when given) is BRL/USDT.
 */
export function isBrUserEligibleForLimitIncrease(
    mantecaLimits: MantecaLimit[] | null,
    activeCurrency?: string | null
): boolean {
    if (!mantecaLimits || mantecaLimits.length === 0) return false
    if (activeCurrency) {
        const normalizedCurrency = activeCurrency.toUpperCase()
        if (normalizedCurrency !== 'BRL' && normalizedCurrency !== 'USDT') return false
    }

    const brlLimit = mantecaLimits.find(
        (l) =>
            (l.asset.toUpperCase() === 'BRL' || l.asset.toUpperCase() === 'USDT') &&
            isBrazilExchangeCountry(l.exchangeCountry)
    )
    if (!brlLimit) return false

    const monthlyLimit = parseFloat(brlLimit.monthlyLimit)
    return monthlyLimit > 0 && monthlyLimit <= BR_SELF_INCREASE_MONTHLY_LIMIT_USDT
}

// ─── Over-limit primary action ─────────────────────────────────────────────

export type OverLimitAction = 'increase' | 'support'

/**
 * what the primary button does while the blocking (red) limits card shows, so the screen never ends on a
 * disabled button (Release 174 review). a limit request cannot raise a per-transaction limit, so that case
 * and every flow without an in-app request goes to support. null when the card does not block.
 */
export function overLimitAction(
    card: Pick<LimitsWarningCardPropsResult, 'type' | 'items'> | null,
    canIncrease: boolean
): OverLimitAction | null {
    if (card?.type !== 'error') return null
    const perTransaction = card.items.some((item) => item.perTransaction)
    return canIncrease && !perTransaction ? 'increase' : 'support'
}
