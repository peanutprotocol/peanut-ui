import type { CaptureResult } from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'

const SESSION_VIEW_DEDUP_KEY = 'ph_session_dedup_v1'
const SESSION_VIEW_DEDUP_MAX_KEYS = 64
const LAST_PAGEVIEW_KEY = 'ph_last_pageview_v1'

/** Window within which a repeated `$pageview` for the same path is treated as a duplicate burst. */
export const PAGEVIEW_BURST_WINDOW_MS = 2_000

/**
 * UI micro-events with 0 PostHog dashboard/view/insight readers (TASK-26079, PR #4573).
 *
 * Dropped centrally in `before_send` — AFTER `noteAppReviewFriction` and
 * `noteStuckAnalyticsEvent` run — so internal runtime taps (e.g.
 * `add_money_back_tapped` for stuck-detector) keep working without churning
 * dozens of component and test files.
 */
export const DROPPED_UI_MICRO_EVENTS: ReadonlySet<string> = new Set<string>([
    ANALYTICS_EVENTS.CONTROL_USED,
    ANALYTICS_EVENTS.ADD_MONEY_VIEWED,
    ANALYTICS_EVENTS.ADD_MONEY_BACK_TAPPED,
    ANALYTICS_EVENTS.ATTENTION_SHOWN,
    ANALYTICS_EVENTS.HOME_SUBMENU_TAPPED,
    ANALYTICS_EVENTS.VERIFIED_PAGE_SHOWN,
    ANALYTICS_EVENTS.VERIFIED_PAGE_ROWS_RESOLVED,
    ANALYTICS_EVENTS.VERIFIED_PAGE_METHOD_TAPPED,
    ANALYTICS_EVENTS.KYC_PV_STEP_VIEWED,
    ANALYTICS_EVENTS.KYC_PV_VERIFIED_VIEWED,
    ANALYTICS_EVENTS.KYC_PV_PICKER_OPENED,
    ANALYTICS_EVENTS.KYC_PV_PICKER_CLOSED,
    ANALYTICS_EVENTS.KYC_SDK_STEP,
    ANALYTICS_EVENTS.KYC_SDK_STATUS_CHANGED,
    ANALYTICS_EVENTS.KYC_SDK_CLOSED,
])

export function isDroppedUiMicroEvent(eventName: string | undefined): boolean {
    return typeof eventName === 'string' && DROPPED_UI_MICRO_EVENTS.has(eventName)
}

/** FNV-1a: a compact comparison fingerprint so raw paths never touch Web Storage. */
function fingerprint(value: string): string {
    let hash = 0x811c9dc5
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i)
        hash = Math.imul(hash, 0x01000193)
    }
    return (hash >>> 0).toString(36)
}

function stringProp(properties: Record<string, unknown> | undefined, key: string): string {
    const value = properties?.[key]
    return typeof value === 'string' ? value : ''
}

function sessionDedupKey(event: CaptureResult): string | null {
    const props = event.properties as Record<string, unknown> | undefined
    switch (event.event) {
        case ANALYTICS_EVENTS.HOME_VIEWED:
            return ANALYTICS_EVENTS.HOME_VIEWED
        case ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED:
            return ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED
        case ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED:
            return `${ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED}:${stringProp(props, 'step')}`
        case ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN:
            return `${ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN}:${stringProp(props, 'source')}:${stringProp(props, 'channel')}:${stringProp(props, 'badge_code')}`
        default:
            return null
    }
}

interface SessionDedupStore {
    sid: string
    seen: string[]
}

function readSessionDedupStore(): SessionDedupStore | null {
    const raw = window.localStorage.getItem(SESSION_VIEW_DEDUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (
        !parsed ||
        typeof parsed !== 'object' ||
        typeof (parsed as SessionDedupStore).sid !== 'string' ||
        !Array.isArray((parsed as SessionDedupStore).seen)
    ) {
        return null
    }
    return parsed as SessionDedupStore
}

/**
 * Deduplicates chatty `/home` and CTA view events to once per PostHog session
 * (keyed by event + distinguishing property such as `step` or `source`/`channel`),
 * modeled on `suppressDuplicateLogin` (TASK-26079).
 *
 * Runs in `before_send` after PostHog assigns/rotates `$session_id`. Fails open
 * when `$session_id` or `localStorage` is unavailable.
 */
export function suppressDuplicateSessionViewEvent(event: CaptureResult | null): CaptureResult | null {
    if (!event) return null
    const key = sessionDedupKey(event)
    if (!key) return event
    const sessionId = event.properties?.$session_id
    if (typeof sessionId !== 'string' || !sessionId) return event

    try {
        const stored = readSessionDedupStore()
        const seen = stored && stored.sid === sessionId ? stored.seen : []
        if (seen.includes(key)) return null
        const nextSeen = seen.length >= SESSION_VIEW_DEDUP_MAX_KEYS ? [...seen.slice(1), key] : [...seen, key]
        window.localStorage.setItem(SESSION_VIEW_DEDUP_KEY, JSON.stringify({ sid: sessionId, seen: nextSeen }))
    } catch {
        // storage unavailable or malformed — a duplicate beats losing activation funnel coverage
    }
    return event
}

/** Strip trailing slashes except for root `/` so `/home/` and `/home` compare equal. */
export function normalizePageviewPathname(pathname: string): string {
    if (!pathname) return '/'
    return pathname.length > 1 ? pathname.replace(/\/+$/, '') || '/' : pathname
}

function extractPageviewPathname(event: CaptureResult): string | null {
    const props = event.properties as Record<string, unknown> | undefined
    const rawPathname = props?.$pathname
    if (typeof rawPathname === 'string' && rawPathname.length > 0) {
        return normalizePageviewPathname(rawPathname)
    }
    const rawUrl = props?.$current_url
    if (typeof rawUrl === 'string' && rawUrl.length > 0) {
        try {
            return normalizePageviewPathname(new URL(rawUrl, 'https://peanut.me').pathname)
        } catch {
            return null
        }
    }
    return null
}

interface LastPageviewRecord {
    key: string
    at: number
}

let lastPageviewMemory: LastPageviewRecord | null = null

function readLastPageview(hasSessionId: boolean): LastPageviewRecord | null {
    if (lastPageviewMemory) return lastPageviewMemory
    if (!hasSessionId) return null
    try {
        const raw = window.sessionStorage.getItem(LAST_PAGEVIEW_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw) as unknown
        if (
            parsed &&
            typeof parsed === 'object' &&
            typeof (parsed as LastPageviewRecord).key === 'string' &&
            typeof (parsed as LastPageviewRecord).at === 'number'
        ) {
            return parsed as LastPageviewRecord
        }
    } catch {
        // storage unavailable
    }
    return null
}

function writeLastPageview(record: LastPageviewRecord, hasSessionId: boolean): void {
    lastPageviewMemory = record
    if (!hasSessionId) return
    try {
        window.sessionStorage.setItem(LAST_PAGEVIEW_KEY, JSON.stringify(record))
    } catch {
        // storage unavailable
    }
}

export function resetPageviewBurstStateForTests(): void {
    lastPageviewMemory = null
    try {
        window.sessionStorage.removeItem(LAST_PAGEVIEW_KEY)
    } catch {}
}

/**
 * Eliminates spurious native root `/` redirect pageviews and sub-2s duplicate
 * same-path `$pageview` bursts (e.g. `posthog.init` racing `PathnamePageviewTracker`,
 * trailing-slash normalization, or rapid WebView reloads) while preserving web `/`
 * landing pageviews and every real route change (TASK-26079).
 */
export function suppressBurstPageview(
    event: CaptureResult | null,
    options: { isNativeBuild: boolean; now?: () => number }
): CaptureResult | null {
    if (!event || event.event !== '$pageview') return event
    const pathname = extractPageviewPathname(event)
    if (!pathname) return event

    // On Capacitor native builds, `/` is LandingPageCapacitorGate's blank redirect shell.
    if (options.isNativeBuild && pathname === '/') return null

    const rawSessionId = event.properties?.$session_id
    const hasSessionId = typeof rawSessionId === 'string' && rawSessionId.length > 0
    const sessionId = hasSessionId ? rawSessionId : ''
    const key = fingerprint(`${sessionId}:${pathname}`)
    const nowMs = (options.now ?? Date.now)()

    const previous = readLastPageview(hasSessionId)
    if (previous && previous.key === key && nowMs >= previous.at && nowMs - previous.at < PAGEVIEW_BURST_WINDOW_MS) {
        return null
    }

    writeLastPageview({ key, at: nowMs }, hasSessionId)
    return event
}
