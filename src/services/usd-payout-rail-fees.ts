import type { UsdPayoutRailFees } from './services.types'
import { API_ERROR_CODES } from './api-error'
import { isRecord } from '@/utils/is-record'

type UsdPayoutRail = UsdPayoutRailFees['rails'][number]['rail']

// A Record, so a rail the OpenAPI contract adds fails the build here until it is listed.
const KNOWN_RAILS: Record<UsdPayoutRail, true> = { ach: true, ach_same_day: true, wire: true }

const isKnownRail = (rail: string): rail is UsdPayoutRail => Object.hasOwn(KNOWN_RAILS, rail)

// A non-negative decimal: `Number()` of anything else is NaN, which shows a wire as free and unblocked.
const isUsdAmount = (value: unknown): value is string => typeof value === 'string' && /^\d+(\.\d+)?$/.test(value)

/**
 * The body of GET /bridge/offramp/rail-fees as the OpenAPI type, or null when
 * it does not have that shape. `response.json()` is untyped: without this
 * check a `{}` (the demo layer's answer for an unknown route) reached render
 * code typed as a full table (PEANUT-UI-V2F).
 *
 * A rail this build does not know is dropped, not rejected: a newer backend
 * then still offers the rails the app can show.
 */
export function parseUsdPayoutRailFees(value: unknown): UsdPayoutRailFees | null {
    if (!isRecord(value) || value.currency !== 'USD' || !isUsdAmount(value.minimumAfterFeeUsd)) return null
    if (!Array.isArray(value.rails)) return null
    const rails: UsdPayoutRailFees['rails'] = []
    for (const entry of value.rails) {
        if (!isRecord(entry) || typeof entry.rail !== 'string' || !isUsdAmount(entry.feeUsd)) return null
        if (!isUsdAmount(entry.railFeeUsd) || !isUsdAmount(entry.minimumUsd)) return null
        if (!isKnownRail(entry.rail)) continue
        const { feeUsd, railFeeUsd, smallPayoutFeeUsd, minimumUsd, bankReceivesUsd, totalUsd } = entry
        const hasSum = bankReceivesUsd !== undefined || totalUsd !== undefined
        if (hasSum && (!isUsdAmount(bankReceivesUsd) || !isUsdAmount(totalUsd))) return null
        rails.push({
            rail: entry.rail,
            feeUsd,
            railFeeUsd,
            // only words about the fee: a table from before it stands
            smallPayoutFeeUsd: isUsdAmount(smallPayoutFeeUsd) ? smallPayoutFeeUsd : '0.00',
            minimumUsd,
            ...(isUsdAmount(bankReceivesUsd) && isUsdAmount(totalUsd) ? { bankReceivesUsd, totalUsd } : {}),
        })
    }
    const schedule = parseSchedule(value.schedule)
    return { currency: 'USD', minimumAfterFeeUsd: value.minimumAfterFeeUsd, rails, ...(schedule && { schedule }) }
}

// Words about the fee, never a price: a schedule this build cannot read leaves the fees above standing.
function parseSchedule(value: unknown): UsdPayoutRailFees['schedule'] {
    if (!isRecord(value) || typeof value.active !== 'boolean' || typeof value.bps !== 'number') return undefined
    const { active, bps, effectiveFrom, flatUsd, sameDayUsd, freeMonthlyUsd, freeRemainingUsd } = value
    if (effectiveFrom !== null && typeof effectiveFrom !== 'string') return undefined
    if (![flatUsd, sameDayUsd, freeMonthlyUsd, freeRemainingUsd].every(isUsdAmount)) return undefined
    return {
        active,
        bps,
        effectiveFrom,
        flatUsd,
        sameDayUsd,
        freeMonthlyUsd,
        freeRemainingUsd,
    } as UsdPayoutRailFees['schedule']
}

/** What a USD payout costs now and what reaches the bank after it. */
export interface UsdPayoutFeeQuote {
    feeUsd: string
    bankReceivesUsd: string
    /** What leaves the balance for it, the fee included. */
    totalUsd: string
}

/** The fresh numbers a 409 FEE_QUOTE_STALE carries, or undefined for any other refusal. */
export function parseStaleFeeQuote(body: unknown): UsdPayoutFeeQuote | undefined {
    if (!isRecord(body) || body.code !== API_ERROR_CODES.FEE_QUOTE_STALE) return undefined
    if (!isUsdAmount(body.feeUsd) || !isUsdAmount(body.bankReceivesUsd) || !isUsdAmount(body.totalUsd)) return undefined
    return { feeUsd: body.feeUsd, bankReceivesUsd: body.bankReceivesUsd, totalUsd: body.totalUsd }
}
