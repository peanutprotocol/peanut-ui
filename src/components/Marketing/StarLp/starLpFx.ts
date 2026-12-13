import { unstable_cache } from 'next/cache'
import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { parseFxRateQuote } from '@/utils/fx.utils'
import { STAR_LP_FX_BACKOFF_MS, starLpFxBackoff } from './starLpFxBackoff'
import { STAR_LP_FX_LAST_KNOWN_MAX_AGE_MS, STAR_LP_FX_LIVE_MAX_AGE_MS, starLpFxReading } from './starLpFx.utils'
import type { StarLpCardRate, StarLpFxRate, StarLpFxReading } from './starLp.types'

/**
 * Indicative rates for the star LPs, read on the server from the same public
 * /fx/rate the app's QR, send and widget screens use, through the sanctioned
 * serverFetch wrapper (no auth header: the rate is public).
 *
 * Last-known snapshot: each pair's last valid quote is kept in Next's Data
 * Cache (unstable_cache; on Vercel, the regional Data Cache that persists
 * across deployments). It revalidates every 5 minutes, the backend's own cache
 * clock. Stale, it is served at once while a background read refreshes it. A
 * failed read throws, and a throw never overwrites the entry, so the last
 * good quote survives an outage until LRU eviction or a purge.
 *
 * The snapshot only holds the number. Which tier a page prints it in is
 * decided per request from the backend's own timestamps (starLpFxReading):
 * live up to 30 minutes, last-known up to 12 hours, then none.
 */

export const STAR_LP_FX_REVALIDATE_S = 300
const FETCH_TIMEOUT_MS = 8_000
// The snapshot can be old after a quiet spell while the API is fine. One more
// read is tried in the render, kept short so an outage costs a visitor at most this.
const REFRESH_TIMEOUT_MS = 2_000
const CARD_RATE_TIMEOUT_MS = 2_500
const MAX_CARD_RATE_EFFECTIVE_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_CARD_RATE_CLOCK_SKEW_MS = 6 * 60 * 60 * 1000
const PLAIN_DECIMAL_RE = /^(?:0|[1-9]\d*)(?:\.\d{1,18})?$/
const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

function parsePositiveCardRate(value: unknown): number | null {
    if (typeof value === 'number') {
        return Number.isFinite(value) && value > 0 && value <= 1e12 ? value : null
    }
    if (typeof value === 'string' && PLAIN_DECIMAL_RE.test(value)) {
        const parsed = Number(value)
        return Number.isFinite(parsed) && parsed > 0 && parsed <= 1e12 ? parsed : null
    }
    return null
}

function parseIsoTimestamp(value: unknown): { iso: string; ms: number } | null {
    if (typeof value !== 'string' || !ISO_TIMESTAMP_RE.test(value)) return null
    const ms = Date.parse(value)
    if (!Number.isFinite(ms)) return null
    return { iso: value, ms }
}

function formatCardRateSource(rawSource: unknown, rawLabel: unknown): { source: string; sourceLabel: string } {
    const label = typeof rawLabel === 'string' ? rawLabel.trim() : ''
    const source = typeof rawSource === 'string' ? rawSource.trim() : ''
    if (label && label.length <= 32) {
        return { source: source || label, sourceLabel: label }
    }
    const lower = source.toLowerCase()
    if (lower.includes('visa')) return { source, sourceLabel: 'Visa CITE' }
    if (lower.includes('fiserv')) return { source, sourceLabel: 'Fiserv' }
    if (lower.includes('payway')) return { source, sourceLabel: 'Payway' }
    if (lower.includes('mastercard')) return { source, sourceLabel: 'Mastercard' }
    if (!source || lower === 'live') return { source: source || 'live', sourceLabel: '' }
    return { source, sourceLabel: source.length <= 24 ? source : '' }
}

function parseCardRateQuote(body: unknown, currency: string, nowMs = Date.now()): StarLpCardRate | null {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null
    const data = body as Record<string, unknown>
    if (typeof data.currency !== 'string' || data.currency.toUpperCase() !== currency) return null
    if (data.base !== undefined && String(data.base).toUpperCase() !== 'USD') return null
    if (data.indicative !== undefined && data.indicative !== true) return null

    const components =
        data.components && typeof data.components === 'object' && !Array.isArray(data.components)
            ? (data.components as Record<string, unknown>)
            : null

    const rate = parsePositiveCardRate(
        data.cardRate ?? data.rate ?? data.unitsPerUsd ?? data.officialUsdRate ?? components?.officialUsdRate
    )
    if (rate === null) return null

    let peanutRate: number | undefined
    const rawPeanutRate = data.peanutRate ?? components?.peanutUsdRate
    if (rawPeanutRate !== undefined) {
        const parsedPeanutRate = parsePositiveCardRate(rawPeanutRate)
        if (parsedPeanutRate === null) return null
        peanutRate = parsedPeanutRate
    }

    let peanutEffectiveAt: string | null | undefined
    if (data.peanutEffectiveAt !== undefined) {
        if (data.peanutEffectiveAt === null) {
            peanutEffectiveAt = null
        } else {
            const parsedPeanutStamp = parseIsoTimestamp(data.peanutEffectiveAt)
            if (!parsedPeanutStamp) return null
            peanutEffectiveAt = parsedPeanutStamp.iso
        }
    }

    // Both observation and generation timestamps are required — never fabricate
    // freshness from Date.now() when the upstream quote is undated.
    const effectiveStamp = parseIsoTimestamp(data.cardEffectiveAt ?? data.effectiveAt)
    const fetchedStamp = parseIsoTimestamp(data.generatedAt ?? data.fetchedAt)
    if (!effectiveStamp || !fetchedStamp) return null

    if (
        nowMs - effectiveStamp.ms > MAX_CARD_RATE_EFFECTIVE_AGE_MS + MAX_CARD_RATE_CLOCK_SKEW_MS ||
        nowMs - effectiveStamp.ms < -MAX_CARD_RATE_CLOCK_SKEW_MS
    ) {
        return null
    }
    if (
        nowMs - fetchedStamp.ms > STAR_LP_FX_LAST_KNOWN_MAX_AGE_MS + MAX_CARD_RATE_CLOCK_SKEW_MS ||
        nowMs - fetchedStamp.ms < -MAX_CARD_RATE_CLOCK_SKEW_MS
    ) {
        return null
    }

    const { source, sourceLabel } = formatCardRateSource(
        data.cardSource ??
            (components?.officialUsdRate !== undefined ? 'visa_cite' : undefined) ??
            data.source ??
            data.provider ??
            data.network,
        data.sourceLabel ?? data.providerLabel
    )

    return {
        currency,
        rate,
        ...(peanutRate !== undefined ? { peanutRate } : {}),
        ...(peanutEffectiveAt !== undefined ? { peanutEffectiveAt } : {}),
        source,
        sourceLabel,
        fetchedAt: fetchedStamp.iso,
        effectiveAt: effectiveStamp.iso,
    }
}

/** One validated read of /fx/rate. Throws on any failure, so a cached snapshot is never replaced by nothing. */
async function readStarLpFxQuote(from: string, to: string, timeoutMs: number): Promise<StarLpFxRate> {
    const query = new URLSearchParams({ from, to })
    const response = await serverFetch(`/fx/rate?${query.toString()}`, {
        includeAuth: false,
        credentials: 'omit',
        redirect: 'error',
        // per-leg budget; the signal caps the whole call (the wrapper retries
        // a GET once on timeout) so a read never waits longer than this
        timeoutMs,
        signal: AbortSignal.timeout(timeoutMs),
        // a slow API is a designed fallback here (the tiers step down)
        silentTimeout: true,
        // the snapshot below is the only cache layer
        cache: 'no-store',
    })
    if (!response.ok) throw new Error(`/fx/rate ${from}→${to} returned ${response.status}`)
    const decoded = await decodeApiResponse(
        response,
        customDecoder<StarLpFxRate>('GET /fx/rate', (body) => {
            const quote = parseFxRateQuote(body, from, to)
            if (!quote) return null
            const source = quote.fromSource === 'identity' ? quote.toSource : quote.fromSource
            if (source === 'identity') return null
            // parseFxRateQuote has checked effectiveAt: an ISO instant, never null on a non-identity pair
            const { effectiveAt } = body as { effectiveAt: string }
            return { from, to, rate: quote.rate, source, fetchedAt: quote.generatedAt, effectiveAt }
        }),
        {
            route: '/fx/rate',
            method: 'GET',
            fallbackMessage: `/fx/rate ${from}→${to} is off-contract or stale`,
        }
    )
    if (!decoded.ok) throw new Error(decoded.error)
    return decoded.data
}

const readSnapshot = unstable_cache(
    (from: string, to: string) => readStarLpFxQuote(from, to, FETCH_TIMEOUT_MS),
    ['star-lp-fx-snapshot'],
    { revalidate: STAR_LP_FX_REVALIDATE_S }
)

function isBackingOff(key: string): boolean {
    return Date.now() < (starLpFxBackoff.get(key) ?? 0)
}

function recordBackoff(key: string): void {
    starLpFxBackoff.set(key, Date.now() + STAR_LP_FX_BACKOFF_MS)
}

/** The pair's quote with the tier it may print in. Never throws. */
export async function fetchStarLpFxReading(fromCurrency: string, toCurrency: string): Promise<StarLpFxReading> {
    const from = fromCurrency.toUpperCase()
    const to = toCurrency.toUpperCase()
    // Next never stores a failed read, so on a hanging API every render would wait out
    // the budget again. After a failed read, renders skip that read for a minute: the
    // cold read when there is no snapshot, the direct read when the snapshot is old.
    const cold = `${from}|${to}|cold`
    const refresh = `${from}|${to}|refresh`
    if (isBackingOff(cold)) return starLpFxReading(null, Date.now())
    let snapshot: StarLpFxRate
    try {
        snapshot = await readSnapshot(from, to)
    } catch {
        // no snapshot at all, and the read that just ran failed
        recordBackoff(cold)
        return starLpFxReading(null, Date.now())
    }
    const reading = starLpFxReading(snapshot, Date.now())
    if (reading.tier === 'live' || isBackingOff(refresh)) return reading
    try {
        return starLpFxReading(await readStarLpFxQuote(from, to, REFRESH_TIMEOUT_MS), Date.now())
    } catch {
        recordBackoff(refresh)
        return reading
    }
}

/**
 * The live rate only (30 minutes), or `null`. For pages that print the rate
 * as a small proof line, where a rounded or old value has no place.
 */
export async function fetchStarLpFxRate(fromCurrency: string, toCurrency: string): Promise<StarLpFxRate | null> {
    const reading = await fetchStarLpFxReading(fromCurrency, toCurrency)
    return reading.tier === 'live' ? reading.quote : null
}

/** ARS per USD at Manteca's sell price, with its tier: the Argentina rate fold prints all three. */
export function fetchUsdArsRate() {
    return fetchStarLpFxReading('USD', 'ARS')
}

/** USD per EUR (Bridge leg): what an incoming SEPA deposit converts at, indicatively. Live only. */
export function fetchEurUsdRate() {
    return fetchStarLpFxRate('EUR', 'USD')
}

/** BRL per USD at Manteca's sell price: the rate a Pix payment executes at. Live only. */
export function fetchUsdBrlRate() {
    return fetchStarLpFxRate('USD', 'BRL')
}

async function readStarLpCardRateFromPath(
    path: '/fx/card-rate' | '/fx/card-markup',
    currency: string,
    timeoutMs: number
): Promise<{ status: number; data: StarLpCardRate | null }> {
    const code = currency.toUpperCase()
    const query = new URLSearchParams({ currency: code })
    const response = await serverFetch(`${path}?${query.toString()}`, {
        includeAuth: false,
        credentials: 'omit',
        redirect: 'error',
        timeoutMs,
        signal: AbortSignal.timeout(timeoutMs),
        silentTimeout: true,
        callerReportsFailures: true,
        cache: 'no-store',
    })
    if (!response.ok) {
        if (path === '/fx/card-rate' && response.status === 404) {
            return { status: 404, data: null }
        }
        throw new Error(`${path} ${code} returned ${response.status}`)
    }
    const decoded = await decodeApiResponse(
        response,
        customDecoder<StarLpCardRate>(`GET ${path}`, (body) => parseCardRateQuote(body, code)),
        {
            route: path,
            method: 'GET',
            fallbackMessage: `${path} ${code} is off-contract or stale`,
        }
    )
    if (!decoded.ok) throw new Error(decoded.error)
    return { status: response.status, data: decoded.data }
}

async function readStarLpCardRate(currency: string, timeoutMs: number): Promise<StarLpCardRate> {
    const primary = await readStarLpCardRateFromPath('/fx/card-rate', currency, timeoutMs)
    if (primary.data) return primary.data
    const fallback = await readStarLpCardRateFromPath('/fx/card-markup', currency, timeoutMs)
    if (!fallback.data) throw new Error(`/fx/card-markup ${currency.toUpperCase()} returned no quote`)
    return fallback.data
}

const readCardRateSnapshot = unstable_cache(
    (_kind: string, currency: string) => readStarLpCardRate(currency, CARD_RATE_TIMEOUT_MS),
    ['star-lp-card-rate-snapshot'],
    { revalidate: STAR_LP_FX_REVALIDATE_S }
)

function isCardRateFresh(quote: StarLpCardRate, nowMs: number): boolean {
    const effectiveMs = Date.parse(quote.effectiveAt)
    const fetchedMs = Date.parse(quote.fetchedAt)
    if (!Number.isFinite(effectiveMs) || !Number.isFinite(fetchedMs)) return false
    const effectiveAge = nowMs - effectiveMs
    const fetchedAge = nowMs - fetchedMs
    return (
        effectiveAge <= MAX_CARD_RATE_EFFECTIVE_AGE_MS + MAX_CARD_RATE_CLOCK_SKEW_MS &&
        effectiveAge >= -MAX_CARD_RATE_CLOCK_SKEW_MS &&
        fetchedAge <= STAR_LP_FX_LAST_KNOWN_MAX_AGE_MS + MAX_CARD_RATE_CLOCK_SKEW_MS &&
        fetchedAge >= -MAX_CARD_RATE_CLOCK_SKEW_MS
    )
}

/**
 * Live foreign-card tourist rate (Visa CITE / Fiserv) from `/fx/card-rate?currency=ARS`.
 * Short ~2.5s budget and graceful `null` on 404/503/network error so callers fall back
 * cleanly until the backend endpoint deploys or during upstream outages. Never throws.
 */
export async function fetchUsdArsCardRate(): Promise<StarLpCardRate | null> {
    const currency = 'ARS'
    const coldKey = `CARD|${currency}|cold`
    const refreshKey = `CARD|${currency}|refresh`

    if (isBackingOff(coldKey)) return null

    let snapshot: StarLpCardRate
    try {
        snapshot = await readCardRateSnapshot('card', currency)
    } catch {
        recordBackoff(coldKey)
        return null
    }

    const nowMs = Date.now()
    if (!isCardRateFresh(snapshot, nowMs)) {
        if (isBackingOff(refreshKey)) return null
        try {
            const fresh = await readStarLpCardRate(currency, REFRESH_TIMEOUT_MS)
            return isCardRateFresh(fresh, Date.now()) ? fresh : null
        } catch {
            recordBackoff(refreshKey)
            return null
        }
    }

    const fetchedAge = nowMs - Date.parse(snapshot.fetchedAt)
    if (fetchedAge > STAR_LP_FX_LIVE_MAX_AGE_MS && !isBackingOff(refreshKey)) {
        try {
            const fresh = await readStarLpCardRate(currency, REFRESH_TIMEOUT_MS)
            return isCardRateFresh(fresh, Date.now()) ? fresh : snapshot
        } catch {
            recordBackoff(refreshKey)
        }
    }

    return snapshot
}
