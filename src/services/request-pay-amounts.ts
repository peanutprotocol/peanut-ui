import type { RequestPayAmounts, RequestPayRail } from './services.types'
import { isRecord } from '@/utils/is-record'

// A Record, so a rail kind the OpenAPI contract adds fails the build here until it is listed.
const KNOWN_KINDS: Record<RequestPayRail['kind'], true> = { peanut_balance: true, crypto: true, bank: true }

const isKnownKind = (kind: string): kind is RequestPayRail['kind'] => Object.hasOwn(KNOWN_KINDS, kind)

const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string'

// An API before `remainingAmount` existed leaves it out; absent reads as "not stated", like null.
const isAbsentStringOrNull = (value: unknown): value is string | null | undefined =>
    value === undefined || isStringOrNull(value)

const isOptionalString = (value: unknown): value is string | undefined =>
    value === undefined || typeof value === 'string'

function parseRate(value: unknown): RequestPayRail['payerAmount']['rate'] | null {
    if (!isRecord(value) || !isStringOrNull(value.asOf)) return null
    const { from, rate, source, to } = value
    if (typeof from !== 'string' || typeof rate !== 'string' || typeof source !== 'string' || typeof to !== 'string')
        return null
    return { asOf: value.asOf, from, rate, source, to }
}

function parsePayerAmount(value: unknown): RequestPayRail['payerAmount'] | null {
    if (!isRecord(value) || !isStringOrNull(value.amount)) return null
    if (typeof value.currency !== 'string' || typeof value.isEstimate !== 'boolean') return null
    if (value.rate === undefined)
        return { amount: value.amount, currency: value.currency, isEstimate: value.isEstimate }
    const rate = parseRate(value.rate)
    return rate ? { amount: value.amount, currency: value.currency, isEstimate: value.isEstimate, rate } : null
}

/**
 * The body of GET /requests/:uuid/pay-amounts as the OpenAPI type, or null
 * when it does not have that shape. `response.json()` is untyped: without this
 * check a body with no `rails` array crashed the pay screen on `rails.find`
 * (PEANUT-UI-V2V).
 *
 * A rail kind this build does not know is dropped, not rejected: a newer
 * backend then still offers the rails the app can show.
 */
export function parseRequestPayAmounts(value: unknown): RequestPayAmounts | null {
    if (!isRecord(value) || typeof value.requestCurrency !== 'string') return null
    if (!isAbsentStringOrNull(value.requestAmount) || !isAbsentStringOrNull(value.remainingAmount)) return null
    if (!Array.isArray(value.rails)) return null
    const rails: RequestPayRail[] = []
    for (const entry of value.rails) {
        if (!isRecord(entry) || typeof entry.kind !== 'string') return null
        const { country, railId, reference } = entry
        if (!isOptionalString(country) || !isOptionalString(railId) || !isOptionalString(reference)) return null
        const payerAmount = parsePayerAmount(entry.payerAmount)
        if (!payerAmount) return null
        if (!isKnownKind(entry.kind)) continue
        rails.push({
            kind: entry.kind,
            payerAmount,
            ...(country !== undefined ? { country } : {}),
            ...(railId !== undefined ? { railId } : {}),
            ...(reference !== undefined ? { reference } : {}),
        })
    }
    return {
        requestCurrency: value.requestCurrency,
        requestAmount: value.requestAmount ?? null,
        remainingAmount: value.remainingAmount ?? null,
        rails,
    }
}
