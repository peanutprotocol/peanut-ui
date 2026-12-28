import type { CapturedNetworkRequest } from 'posthog-js'

/**
 * Ad click identifiers (fbclid, twclid, gclid, …) that must never enter analytics,
 * error reporting, or deferred store handoffs (TASK-23382, TASK-25637).
 *
 * Campaign tags (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`)
 * stay intact; per-click identifiers are stripped from URLs (raw and percent-encoded)
 * and removed from PostHog's auto-extracted event/$set/$set_once properties.
 */
export const AD_CLICK_ID_PARAMS = [
    'gclid',
    'gbraid',
    'wbraid',
    'dclid',
    'fbclid',
    'twclid',
    'ttclid',
    'msclkid',
    'li_fat_id',
    'sc_click_id',
    'rdt_cid',
    'yclid',
    'epik',
    'igshid',
] as const

const CLICK_ID_SET: ReadonlySet<string> = new Set(AD_CLICK_ID_PARAMS)
const CLICK_ID_PATTERN = AD_CLICK_ID_PARAMS.join('|')
const CLICK_ID_HINT = new RegExp(`(?:${CLICK_ID_PATTERN})`, 'i')

// Matches a raw query parameter (`?fbclid=…` or `&fbclid=…`), preserving whether `?`
// started the query so a following `&` promotes cleanly back to `?`. A bare query string
// (Sentry's `request.query_string`) has no `?`, so the start of the value counts too.
const RAW_CLICK_ID_PARAM = new RegExp(`(^|[?&])(?:${CLICK_ID_PATTERN})=[^\\s"'<>&#]*(&?)`, 'gi')
// Matches percent-encoded query params (`%3Ffbclid%3D…`, `%26twclid%3D…`, including double-encoded `%253F…`).
const ENCODED_CLICK_ID_PARAM = new RegExp(
    `(%(?:25)*(?:3f|26))(?:${CLICK_ID_PATTERN})%(?:25)*3d[^\\s"'<>&%]*(?:%(?:(?!(?:25)*(?:26|23))[0-9a-f]{2})[^\\s"'<>&%]*)*(%(?:25)*26)?`,
    'gi'
)

function isClickIdPropertyKey(key: string): boolean {
    const lower = key.toLowerCase()
    if (CLICK_ID_SET.has(lower)) return true
    return lower.startsWith('$initial_') && CLICK_ID_SET.has(lower.slice('$initial_'.length))
}

/**
 * Removes every ad click-ID query parameter from a URL or string, both raw and
 * percent-encoded (such as inside `redirect_uri`). Preserves path, `#hash`, and
 * all other query parameters (`utm_*`, `code`, `c`, `v`, `i`, …).
 */
export function stripAdClickIds(value: string): string {
    if (!CLICK_ID_HINT.test(value)) return value
    let next = value
    // Loop because adjacent click IDs (`?fbclid=1&twclid=2`) share the delimiter between them.
    let prev = ''
    while (next !== prev) {
        prev = next
        next = next.replace(RAW_CLICK_ID_PARAM, (_match, prefix: string, trailingAmp: string) =>
            trailingAmp ? prefix : ''
        )
        next = next.replace(ENCODED_CLICK_ID_PARAM, (_match, prefix: string, trailingAmp: string | undefined) => {
            const isQuestion = /3f$/i.test(prefix)
            if (isQuestion) return trailingAmp ? prefix : ''
            return trailingAmp ?? ''
        })
    }
    return next
}

/**
 * Strips ad click IDs from every URL/string and deletes PostHog's auto-extracted
 * `<clickId>` and `$initial_<clickId>` properties in place across top-level keys,
 * `properties`, `$set`, `$set_once`, and Sentry event trees.
 */
export function redactAdClickIds<T>(value: T): T {
    const seen = new WeakSet<object>()
    const scrub = (input: unknown): unknown => {
        if (typeof input === 'string') return stripAdClickIds(input)
        if (!input || typeof input !== 'object' || seen.has(input)) return input
        seen.add(input)
        // Replay events carry gzipped bytes in `cv`; never scan or mutate them.
        if (typeof (input as { cv?: unknown }).cv === 'string') return input
        if (Array.isArray(input)) {
            for (let i = 0; i < input.length; i++) {
                const current = input[i]
                const next = scrub(current)
                if (next !== current) input[i] = next
            }
            return input
        }
        const record = input as Record<string, unknown>
        for (const childKey of Object.keys(record)) {
            if (childKey === '__proto__' || childKey === 'constructor' || childKey === 'prototype') continue
            if (isClickIdPropertyKey(childKey)) {
                delete record[childKey]
                continue
            }
            const current = record[childKey]
            const next = scrub(current)
            if (next !== current) {
                Object.defineProperty(record, childKey, {
                    value: next,
                    writable: true,
                    enumerable: true,
                    configurable: true,
                })
            }
        }
        return input
    }
    return scrub(value) as T
}

/**
 * Session replay hook for network entries and replay page URLs (`{ name: href }`).
 */
export function maskAdClickIdsInReplayRequest(request: CapturedNetworkRequest): CapturedNetworkRequest {
    return typeof request.name === 'string' ? { ...request, name: stripAdClickIds(request.name) } : request
}
