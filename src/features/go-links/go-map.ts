import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { cleanMarketingValue } from '@/utils/attribution-values'

/**
 * Short links: peanut.me/go/<key> answers a 307 to its mapped peanut.me path.
 * Rules: mono projects/acquisition-attribution/design-go-engine.md and
 * mono engineering/ui/tracked-links.md § Redirect map.
 *
 * Primary source: `src/content/content/go-links/links.json` (mirrored from
 * `mono/content/go-links/links.json` so non-engineering edits ship without a
 * code PR). Falls back to `BASELINE_GO_REDIRECTS` until that file is mirrored.
 *
 * Security invariants:
 * - Every entry is checked through `goRedirectDestination` on read: invalid or
 *   off-origin entries answer 404 and never redirect off peanut.me or into /go/.
 * - Incoming visitor query params never overwrite the entry's destination params.
 * - Only sanitized `utm_content` and `utm_term` fill missing gaps; unreplaced
 *   ad macros (`{{...}}`, `%%...%%`) and all ad click IDs (`fbclid`, `twclid`,
 *   `gclid`, etc.) are dropped from the 307 Location header.
 */
export interface GoLinkEntry {
    destination: string
    printed?: boolean
}

export const BASELINE_GO_REDIRECTS: Readonly<Record<string, GoLinkEntry>> = {
    app: { destination: '/app' },
    // Palermo posters (TASK-24170). Printed QR codes: never remove a key, only change its value.
    // /c/squirrel is the poster's own landing page; its button carries `squirrel` as the inviter.
    'palermo/1': {
        destination: '/c/squirrel?utm_source=poster&utm_medium=cpm&utm_campaign=palermo-posters-2026-11&utm_content=p1',
        printed: true,
    },
    'palermo/2': {
        destination: '/c/squirrel?utm_source=poster&utm_medium=cpm&utm_campaign=palermo-posters-2026-11&utm_content=p2',
        printed: true,
    },
    'palermo/3': {
        destination: '/c/squirrel?utm_source=poster&utm_medium=cpm&utm_campaign=palermo-posters-2026-11&utm_content=p3',
        printed: true,
    },
}

const ORIGIN = 'https://peanut.me'
const GO_KEY_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/
const MERGEABLE_VISITOR_PARAMS = ['utm_content', 'utm_term'] as const

export interface LoadedGoLinksMap {
    entries: Readonly<Record<string, GoLinkEntry>>
    contentHash: string
    source: 'content' | 'baseline'
}

/** Parses and validates a raw `links.json` object, dropping malformed keys/entries cleanly. */
export function parseGoLinksJson(raw: string): { entries: Record<string, GoLinkEntry>; contentHash: string } | null {
    try {
        const parsed = JSON.parse(raw) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
        const sourceObj =
            'links' in parsed && parsed.links && typeof parsed.links === 'object' && !Array.isArray(parsed.links)
                ? (parsed.links as Record<string, unknown>)
                : (parsed as Record<string, unknown>)
        const entries: Record<string, GoLinkEntry> = {}
        for (const [rawKey, value] of Object.entries(sourceObj)) {
            if (rawKey === '$schema' || rawKey === 'version' || rawKey === 'description') continue
            const key = rawKey.toLowerCase()
            if (!GO_KEY_PATTERN.test(key)) continue
            let destination: string | null = null
            let printed = false
            if (typeof value === 'string') {
                destination = goRedirectDestination(value)
            } else if (value && typeof value === 'object' && !Array.isArray(value)) {
                const record = value as Record<string, unknown>
                if (typeof record.destination === 'string') {
                    destination = goRedirectDestination(record.destination)
                    printed = record.printed === true
                }
            }
            if (destination) {
                entries[key] = printed ? { destination, printed: true } : { destination }
            }
        }
        const contentHash = createHash('sha256').update(raw).digest('hex').slice(0, 16)
        return { entries, contentHash }
    } catch {
        return null
    }
}

let cachedMap: LoadedGoLinksMap | null = null

export function loadGoLinksMap(contentFilePath?: string): LoadedGoLinksMap {
    if (!contentFilePath && cachedMap) return cachedMap
    const filePath = contentFilePath ?? path.join(process.cwd(), 'src/content/content/go-links/links.json')
    try {
        const raw = readFileSync(filePath, 'utf8')
        const parsed = parseGoLinksJson(raw)
        if (parsed && Object.keys(parsed.entries).length > 0) {
            const loaded: LoadedGoLinksMap = {
                entries: parsed.entries,
                contentHash: parsed.contentHash,
                source: 'content',
            }
            if (!contentFilePath) cachedMap = loaded
            return loaded
        }
    } catch {
        // Content file not yet mirrored into src/content; use baseline map safely.
    }
    const fallbackRaw = JSON.stringify(BASELINE_GO_REDIRECTS)
    const fallback: LoadedGoLinksMap = {
        entries: BASELINE_GO_REDIRECTS,
        contentHash: createHash('sha256').update(fallbackRaw).digest('hex').slice(0, 16),
        source: 'baseline',
    }
    if (!contentFilePath) cachedMap = fallback
    return fallback
}

/** Flat key -> destination map for backward-compatible callers and tests. */
export const GO_REDIRECTS: Readonly<Record<string, string>> = Object.fromEntries(
    Object.entries(loadGoLinksMap().entries).map(([k, v]) => [k, v.destination])
)

/** The destination of /go/<segments>, or null when no key matches or its path is not ours. */
export function resolveGoRedirect(
    segments: string[],
    map: Readonly<Record<string, GoLinkEntry>> = loadGoLinksMap().entries
): string | null {
    const key = segments.join('/').toLowerCase()
    // Keys such as `constructor` must not read the object prototype.
    if (!Object.prototype.hasOwnProperty.call(map, key)) return null
    return goRedirectDestination(map[key].destination)
}

export interface ResolvedGoRedirect {
    key: string
    destination: string
    contentHash: string
}

export function resolveGoRedirectWithMeta(segments: string[]): ResolvedGoRedirect | null {
    const loaded = loadGoLinksMap()
    const key = segments.join('/').toLowerCase()
    if (!Object.prototype.hasOwnProperty.call(loaded.entries, key)) return null
    const destination = goRedirectDestination(loaded.entries[key].destination)
    if (!destination) return null
    return { key, destination, contentHash: loaded.contentHash }
}

/** The same-origin path a destination resolves to, or null when it leaves peanut.me or loops into /go/. */
export function goRedirectDestination(target: string): string | null {
    try {
        const url = new URL(target, ORIGIN)
        if (!target.startsWith('/') || url.origin !== ORIGIN) return null
        // The router decodes the path again, so `/%2Fevil.com` must not become //evil.com there.
        const decodedPath = decodeURIComponent(url.pathname)
        if (/^\/[\\/]/.test(decodedPath) || /^\/go(\/|$)/i.test(decodedPath)) return null
        const out = url.pathname + url.search + url.hash
        // What the browser parses from the Location header must still be peanut.me.
        return new URL(out, ORIGIN).origin === ORIGIN ? out : null
    } catch {
        return null
    }
}

/**
 * Merges visitor query params into a validated `/go/` destination:
 * - Every param already on the entry's destination wins (immutable).
 * - Only `utm_content` and `utm_term` fill missing gaps after `cleanMarketingValue`
 *   (which drops unreplaced macros like `{{ad.id}}`, URLs, emails, UUIDs, >128 chars).
 * - Every other visitor param — including all ad click IDs (`fbclid`, `twclid`, `gclid`, etc.) — is dropped.
 */
export function mergeGoDestination(destination: string, incomingParams: URLSearchParams): string {
    const url = new URL(destination, ORIGIN)
    for (const param of MERGEABLE_VISITOR_PARAMS) {
        if (url.searchParams.has(param)) continue
        const raw = incomingParams.get(param)
        if (!raw || raw.includes('{{') || raw.includes('}}') || raw.includes('%%')) continue
        const cleaned = cleanMarketingValue(raw)
        if (cleaned) url.searchParams.set(param, cleaned)
    }
    return url.pathname + url.search + url.hash
}
