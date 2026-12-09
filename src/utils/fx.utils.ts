import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import type { paths } from '@/types/api.generated'

// This module is imported by the /api/exchange-rate route (a React Server
// module) — it must stay free of client-only imports (react hooks). That is
// why it lives apart from utils/currency.ts, which pulls in useCurrency.

type FxRateResponse = paths['/fx/rate']['get']['responses'][200]['content']['application/json']
type FxRatesResponse = paths['/fx/rates']['get']['responses'][200]['content']['application/json']
type FxCardMarkupResponse = paths['/fx/card-markup']['get']['responses'][200]['content']['application/json']
type FxFeesResponse = paths['/fx/fees']['get']['responses'][200]['content']['application/json']
type FxReferenceResponse = paths['/fx/reference']['get']['responses'][200]['content']['application/json']
type FxSelection = FxRateResponse['selection']
type FxSource = FxRateResponse['fromSource']
const PLAIN_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/
// The API market, its shared HTTP cache, and the legacy compatibility route
// each hold a successful response for at most five minutes. Fifteen minutes
// bounds the full chain without accepting an old replay as current.
const MAX_GENERATED_AGE_MS = 15 * 60 * 1000
const MAX_PROVIDER_EFFECTIVE_AGE_MS = 24 * 60 * 60 * 1000
const MAX_REFERENCE_EFFECTIVE_AGE_MS = 30 * 24 * 60 * 60 * 1000
// Bound for comparisons between two backend-stamped times. Both come from the
// same clock, so this stays tight — it is a real sanity check on the payload.
const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000
// Bound for anything compared against the DEVICE clock, which we do not
// control. At five minutes a phone whose clock drifted rejects every response
// the backend can possibly send — permanently, with no fallback path left now
// that the local implementation is gone. Staleness is still genuinely bounded
// by the backend-only observation checks below, which no device clock can
// affect, so this allowance costs correctness nothing.
const MAX_CLIENT_CLOCK_SKEW_MS = 6 * 60 * 60 * 1000
// The backend constrains each USD leg to [1e-9, 1e9]. A cross-rate is a
// quotient of two legs, so its corresponding safe envelope is [1e-18, 1e18].
const MIN_DISPLAY_RATE = 1e-18
const MAX_DISPLAY_RATE = 1e18

export class FxApiError extends Error {
    constructor(
        readonly status: number,
        from: string,
        to: string,
        readonly retryAfter: string | null = null
    ) {
        super(`FX API returned ${status} for ${from}→${to}`)
        this.name = 'FxApiError'
    }
}

function timestamp(value: unknown): number | null {
    if (typeof value !== 'string') return null
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) && new Date(parsed).toISOString() === value ? parsed : null
}

function isFxSelection(value: unknown): value is FxSelection {
    return value === 'identity' || value === 'provider_pair' || value === 'reference_pair'
}

function isFxSource(value: unknown): value is FxSource {
    return value === 'identity' || value === 'bridge' || value === 'manteca' || value === 'reference'
}

function isProviderSource(value: FxSource): value is 'bridge' | 'manteca' {
    return value === 'bridge' || value === 'manteca'
}

function isSelectionSource(currency: string, source: FxSource, selection: Exclude<FxSelection, 'identity'>): boolean {
    if (currency === 'USD') return source === 'identity'
    if (selection === 'provider_pair') return isProviderSource(source)
    return source === 'reference'
}

export interface FxRateQuote {
    rate: number
    /** `to` units it costs to buy one `from`; null when the body has no usable one. */
    buyRate: number | null
    fromSource: FxSource
    toSource: FxSource
    /** Backend `generatedAt`, ISO. */
    generatedAt: string
}

/**
 * The side of a pair a flow pays. `sell` is `rate`, the `to` units one `from`
 * sells for: USD → EUR is a withdrawal. `buy` is `buyRate`, the `to` units it
 * costs to buy one `from`: USD → EUR read this way is a EUR deposit.
 */
export type FxRateSide = 'sell' | 'buy'

/** A buyRate inside the same envelope as `rate`, or null. */
function parseBuyRate(value: unknown): number | null {
    if (typeof value !== 'string' || !PLAIN_DECIMAL.test(value)) return null
    const rate = Number(value)
    return Number.isFinite(rate) && rate >= MIN_DISPLAY_RATE && rate <= MAX_DISPLAY_RATE ? rate : null
}

function parseFxRateResponse(value: unknown, from: string, to: string, side: FxRateSide): number | null {
    const quote = parseFxRateQuote(value, from, to)
    return (side === 'buy' ? quote?.buyRate : quote?.rate) ?? null
}

/**
 * Validates a /fx/rate body against the full contract. Exported for server
 * readers (the star LPs) that also need the source and timestamp.
 */
export function parseFxRateQuote(value: unknown, from: string, to: string): FxRateQuote | null {
    if (!value || typeof value !== 'object') return null

    const data = value as Partial<FxRateResponse>
    if (data.from !== from || data.to !== to) return null
    if (data.basis !== 'display_sell' || data.indicative !== true) return null
    if (!isFxSelection(data.selection) || !isFxSource(data.fromSource) || !isFxSource(data.toSource)) return null
    if (typeof data.rate !== 'string' || !PLAIN_DECIMAL.test(data.rate)) return null

    const generatedAt = timestamp(data.generatedAt)
    if (generatedAt === null) return null
    const generatedAge = Date.now() - generatedAt
    if (generatedAge > MAX_GENERATED_AGE_MS + MAX_CLIENT_CLOCK_SKEW_MS || generatedAge < -MAX_CLIENT_CLOCK_SKEW_MS) {
        return null
    }

    // Identity is handled locally before the request. Every backend response
    // consumed here must therefore be one complete non-identity domain.
    if (data.selection === 'identity' || data.effectiveAt === null) return null
    if (
        !isSelectionSource(from, data.fromSource, data.selection) ||
        !isSelectionSource(to, data.toSource, data.selection)
    ) {
        return null
    }

    const effectiveAt = timestamp(data.effectiveAt)
    if (effectiveAt === null) return null
    const maxObservationAge =
        data.selection === 'provider_pair' ? MAX_PROVIDER_EFFECTIVE_AGE_MS : MAX_REFERENCE_EFFECTIVE_AGE_MS
    const observationAgeAtGeneration = generatedAt - effectiveAt
    const effectiveAgeNow = Date.now() - effectiveAt
    if (
        observationAgeAtGeneration > maxObservationAge ||
        observationAgeAtGeneration < -MAX_FUTURE_CLOCK_SKEW_MS ||
        effectiveAgeNow > maxObservationAge + MAX_GENERATED_AGE_MS + MAX_CLIENT_CLOCK_SKEW_MS ||
        effectiveAgeNow < -MAX_CLIENT_CLOCK_SKEW_MS
    ) {
        return null
    }

    const rate = Number(data.rate)
    if (!Number.isFinite(rate) || rate < MIN_DISPLAY_RATE || rate > MAX_DISPLAY_RATE) return null
    return {
        rate,
        buyRate: parseBuyRate(data.buyRate),
        fromSource: data.fromSource,
        toSource: data.toSource,
        generatedAt: data.generatedAt as string,
    }
}

/**
 * Reads the backend's shared indicative display rate. This is the common
 * implementation for first-party browser/native clients and the web
 * compatibility route. Commit paths still use getCurrencyPrice to fetch an
 * execution-side quote.
 */
export async function fetchDisplayRate(
    fromCurrency: string,
    toCurrency: string,
    side: FxRateSide = 'sell'
): Promise<number> {
    const from = fromCurrency.toUpperCase()
    const to = toCurrency.toUpperCase()
    // Exact mathematical identity does not depend on network availability and
    // was the established UI behavior before the shared API existed.
    if (from === to) return 1

    const query = new URLSearchParams({ from, to })
    const response = await apiFetch(`/fx/rate?${query.toString()}`, {
        method: 'GET',
        includeAuth: false,
        credentials: 'omit',
        redirect: 'error',
        timeoutMs: 10_000,
    })
    if (!response.ok) {
        throw new FxApiError(response.status, from, to, response.headers?.get?.('Retry-After') ?? null)
    }

    const decoded = await decodeApiResponse(
        response,
        customDecoder('GET /fx/rate', (body) => parseFxRateResponse(body, from, to, side)),
        {
            route: 'GET /fx/rate',
            fallbackMessage: `FX API returned an invalid rate contract for ${from}→${to}`,
        }
    )
    if (!decoded.ok) {
        if (decoded.kind === 'invalid_json') {
            throw new Error(`FX API returned invalid JSON for ${from}→${to}`)
        }
        throw new Error(`FX API returned an invalid rate contract for ${from}→${to}`)
    }
    return decoded.data
}

export interface CardMarkup {
    /** Markup as a fraction: card price = peanut price × (1 + rate). */
    rate: number
    /** Whether the backend computed this from live observations or served its documented assumption. */
    source: 'live' | 'static'
}

// A card costing half again as much as Peanut is an upstream fault, not a
// saving worth advertising. The backend already bounds its live lane tighter;
// this is the client's own refusal to render an absurd claim.
const MAX_CARD_MARKUP = 0.5
// The backend accepts an official rate up to seven days old (central banks
// publish on business days), so the client cannot be stricter than that.
const MAX_OFFICIAL_EFFECTIVE_AGE_MS = 7 * 24 * 60 * 60 * 1000

function positiveDecimal(value: unknown): number | null {
    if (typeof value !== 'string' || !PLAIN_DECIMAL.test(value)) return null
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

function nonNegativeDecimal(value: unknown): number | null {
    if (typeof value !== 'string' || !PLAIN_DECIMAL.test(value)) return null
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

/**
 * Three outcomes, not two. "The backend published no comparison" and "the
 * response could not be trusted" must stay apart: the first has to render
 * nothing, the second may fall back to a local assumption. Collapsing them
 * advertises a saving on evidence that there is none.
 */
type CardMarkupResult = { kind: 'markup'; markup: CardMarkup } | { kind: 'none' } | { kind: 'invalid' }

const INVALID: CardMarkupResult = { kind: 'invalid' }
const NONE: CardMarkupResult = { kind: 'none' }

function parseCardMarkupResponse(value: unknown, currency: string, lockedPeanutRate?: number | null): CardMarkupResult {
    if (!value || typeof value !== 'object') return INVALID

    const data = value as Partial<FxCardMarkupResponse>
    if (data.currency !== currency || data.indicative !== true) return INVALID
    if (data.source !== 'live' && data.source !== 'static') return INVALID

    const generatedAt = timestamp(data.generatedAt)
    if (generatedAt === null) return INVALID
    const generatedAge = Date.now() - generatedAt
    if (generatedAge > MAX_GENERATED_AGE_MS + MAX_CLIENT_CLOCK_SKEW_MS || generatedAge < -MAX_CLIENT_CLOCK_SKEW_MS) {
        return INVALID
    }

    // A well-formed zero is the backend stating there is no gap to show. That
    // is an answer, not a fault, and it must not fall back to an assumption.
    //
    // Compare the parsed value, not the literal text: the wire pattern also
    // admits "0.0" and "0.00", and matching only "0" would send those down the
    // invalid path — straight back to the static claim this branch exists to
    // prevent.
    if (typeof data.markupPct !== 'string' || !PLAIN_DECIMAL.test(data.markupPct)) return INVALID
    const markupPct = Number(data.markupPct)
    if (!Number.isFinite(markupPct) || markupPct < 0) return INVALID
    if (markupPct === 0) return NONE
    if (markupPct >= MAX_CARD_MARKUP) return INVALID
    // Never surface a savings figure from a static fallback; hide it instead.
    if (data.source === 'static') return NONE

    // A live answer without its inputs cannot be a live answer.
    const components = data.components
    if (!components || typeof components !== 'object') return INVALID
    const officialUsdRate = positiveDecimal(components.officialUsdRate)
    const issuerFeePct = nonNegativeDecimal(components.issuerFeePct)
    if (positiveDecimal(components.peanutUsdRate) === null || officialUsdRate === null || issuerFeePct === null) {
        return INVALID
    }
    if (issuerFeePct >= 1) return INVALID

    // The backend bounds how old an observation may be; this is the client's
    // own ceiling, so a frozen upstream behind a fresh generatedAt is caught.
    const effectiveAt = timestamp(data.effectiveAt)
    if (effectiveAt === null) return INVALID
    const effectiveAge = Date.now() - effectiveAt
    if (
        effectiveAge > MAX_OFFICIAL_EFFECTIVE_AGE_MS + MAX_CLIENT_CLOCK_SKEW_MS ||
        effectiveAge < -MAX_CLIENT_CLOCK_SKEW_MS
    ) {
        return INVALID
    }

    // A caller holding a locked Peanut price must compare a card against THAT
    // price. Otherwise the saving on screen is not the saving the user gets.
    if (typeof lockedPeanutRate === 'number' && lockedPeanutRate > 0) {
        // The issuer fee is charged on top of the converted amount, so the
        // rate a cardholder receives is the official rate divided by 1 + fee.
        const lockedMarkup = lockedPeanutRate / (officialUsdRate / (1 + issuerFeePct)) - 1
        if (!Number.isFinite(lockedMarkup) || lockedMarkup <= 0 || lockedMarkup >= MAX_CARD_MARKUP) {
            // The locked price beats no card, or the recompute is nonsense.
            // Falling back to the market number here would publish exactly the
            // claim this recompute exists to prevent.
            return NONE
        }
        return { kind: 'markup', markup: { rate: lockedMarkup, source: 'live' } }
    }
    return { kind: 'markup', markup: { rate: markupPct, source: 'live' } }
}

/**
 * Reads the backend's indicative card-vs-Peanut markup.
 *
 * Returns `null` when the backend published no live comparison (including a
 * zero gap or a static-only payload), and throws when the response could not be
 * obtained or could not be trusted. `useCardMarkupRate` catches throws and
 * hides the optional comparison so a missing or stale rate never renders a
 * savings claim.
 *
 * @param lockedPeanutRate Optional. Local-currency units per USD the caller has
 *        already locked (a QR payment does), so the saving reflects the rate
 *        the user actually gets.
 */
export async function fetchCardMarkup(
    currencyCode: string,
    lockedPeanutRate?: number | null
): Promise<CardMarkup | null> {
    const currency = currencyCode.toUpperCase()
    const query = new URLSearchParams({ currency })
    const response = await apiFetch(`/fx/card-markup?${query.toString()}`, {
        method: 'GET',
        includeAuth: false,
        credentials: 'omit',
        redirect: 'error',
        timeoutMs: 10_000,
        /*
         * A timeout here is not an incident: `useCardMarkupRate` catches it
         * and hides the optional comparison row rather than blocking the
         * payment flow (PEANUT-UI-SZT). Scoped to the timeout — a non-2xx, bad
         * JSON or a broken contract still reports, because none of those are
         * expected.
         */
        silentTimeout: true,
    })
    if (!response.ok) {
        throw new FxApiError(response.status, currency, 'card-markup', response.headers?.get?.('Retry-After') ?? null)
    }

    const decoded = await decodeApiResponse(
        response,
        customDecoder<{ markup: CardMarkup | null }>('GET /fx/card-markup', (body) => {
            const result = parseCardMarkupResponse(body, currency, lockedPeanutRate)
            if (result.kind === 'invalid') return null
            return { markup: result.kind === 'none' ? null : result.markup }
        }),
        {
            route: 'GET /fx/card-markup',
            fallbackMessage: `FX API returned an invalid card-markup contract for ${currency}`,
        }
    )
    if (!decoded.ok) {
        if (decoded.kind === 'invalid_json') {
            throw new Error(`FX API returned invalid JSON for the ${currency} card markup`)
        }
        throw new Error(`FX API returned an invalid card-markup contract for ${currency}`)
    }
    return decoded.data.markup
}

export interface FxBulkRateEntry {
    code: string
    /** Quote-currency units per 1 base unit on sell / withdraw / QR side. */
    sellRate: number
    /** Quote-currency units per 1 base unit on buy / add-money side. */
    buyRate: number
    effectiveAt: string | null
}

export interface FxBulkRatesSnapshot {
    base: string
    generatedAt: string
    rates: Record<string, FxBulkRateEntry>
}

export async function fetchDisplayRates(baseCurrency = 'USD'): Promise<FxBulkRatesSnapshot> {
    const base = baseCurrency.toUpperCase()
    const query = new URLSearchParams({ base })
    const response = await apiFetch(`/fx/rates?${query.toString()}`, {
        method: 'GET',
        includeAuth: false,
        credentials: 'omit',
        redirect: 'error',
        timeoutMs: 10_000,
    })
    if (!response.ok) {
        throw new FxApiError(response.status, base, 'rates', response.headers?.get?.('Retry-After') ?? null)
    }

    const decoded = await decodeApiResponse(
        response,
        customDecoder<FxBulkRatesSnapshot>('GET /fx/rates', (raw) => {
            if (!raw || typeof raw !== 'object') return null
            const data = raw as Partial<FxRatesResponse>
            if (data.base !== base || !Array.isArray(data.rates) || typeof data.generatedAt !== 'string') {
                return null
            }
            const rates: Record<string, FxBulkRateEntry> = {}
            for (const row of data.rates) {
                if (!row || typeof row.code !== 'string') continue
                const sellRate = Number(row.unitsPerBase)
                // Backward-compatible with pre-deploy backend where buyUnitsPerBase is absent.
                const buyRate = typeof row.buyUnitsPerBase === 'string' ? Number(row.buyUnitsPerBase) : sellRate
                if (!Number.isFinite(sellRate) || sellRate <= 0 || !Number.isFinite(buyRate) || buyRate <= 0) continue
                rates[row.code.toUpperCase()] = {
                    code: row.code.toUpperCase(),
                    sellRate,
                    buyRate,
                    effectiveAt: typeof row.effectiveAt === 'string' ? row.effectiveAt : null,
                }
            }
            return { base, generatedAt: data.generatedAt, rates }
        }),
        {
            route: 'GET /fx/rates',
            fallbackMessage: `FX API returned an invalid rates contract for ${base}`,
        }
    )
    if (!decoded.ok) {
        if (decoded.kind === 'invalid_json') {
            throw new Error(`FX API returned invalid JSON for ${base} rates`)
        }
        throw new Error(`FX API returned an invalid rates contract for ${base}`)
    }
    return decoded.data
}

export type FxFeeSchedule = FxFeesResponse
export type FxReferenceBenchmarks = FxReferenceResponse
export type FxBenchmarkEntry = FxReferenceResponse['benchmarks'][number]
export type FxBenchmarkKey = FxBenchmarkEntry['key']

export async function fetchFeeSchedule(): Promise<FxFeeSchedule> {
    const response = await apiFetch('/fx/fees', {
        method: 'GET',
        includeAuth: false,
        credentials: 'omit',
        redirect: 'error',
        timeoutMs: 10_000,
        silentTimeout: true,
    })
    if (!response.ok) {
        throw new FxApiError(response.status, 'FX', 'fees', response.headers?.get?.('Retry-After') ?? null)
    }

    const decoded = await decodeApiResponse(
        response,
        customDecoder<FxFeeSchedule>('GET /fx/fees', (raw) => {
            if (!raw || typeof raw !== 'object') return null
            const data = raw as Partial<FxFeeSchedule>
            if (!Array.isArray(data.bankTransfers) || !data.card || !data.crypto) return null
            return data as FxFeeSchedule
        }),
        {
            route: 'GET /fx/fees',
            fallbackMessage: 'FX API returned an invalid fees contract',
        }
    )
    if (!decoded.ok) {
        if (decoded.kind === 'invalid_json') {
            throw new Error('FX API returned invalid JSON for fees')
        }
        throw new Error('FX API returned an invalid fees contract')
    }
    return decoded.data
}

export async function fetchReferenceBenchmarks(currencyCode: string): Promise<FxReferenceBenchmarks | null> {
    const currency = currencyCode.toUpperCase()
    const query = new URLSearchParams({ currency })
    const response = await apiFetch(`/fx/reference?${query.toString()}`, {
        method: 'GET',
        includeAuth: false,
        credentials: 'omit',
        redirect: 'error',
        timeoutMs: 10_000,
        silentTimeout: true,
    })
    if (response.status === 404) return null
    if (!response.ok) {
        throw new FxApiError(response.status, currency, 'reference', response.headers?.get?.('Retry-After') ?? null)
    }

    const decoded = await decodeApiResponse(
        response,
        customDecoder<FxReferenceBenchmarks>('GET /fx/reference', (raw) => {
            if (!raw || typeof raw !== 'object') return null
            const data = raw as Partial<FxReferenceBenchmarks>
            if (data.currency !== currency || !Array.isArray(data.benchmarks) || data.benchmarks.length === 0) {
                return null
            }
            return data as FxReferenceBenchmarks
        }),
        {
            route: 'GET /fx/reference',
            fallbackMessage: `FX API returned an invalid benchmarks contract for ${currency}`,
        }
    )
    if (!decoded.ok) {
        if (decoded.kind === 'invalid_json') {
            throw new Error(`FX API returned invalid JSON for ${currency} benchmarks`)
        }
        throw new Error(`FX API returned an invalid benchmarks contract for ${currency}`)
    }
    return decoded.data
}
