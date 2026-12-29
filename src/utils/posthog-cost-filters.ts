import type { CaptureResult, PostHog } from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'

const REPEAT_STORE_KEY = 'ph_session_dedup_v1'
const REPEAT_STORE_MAX_KEYS = 64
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

type EventProperties = Record<string, unknown>

/** How often a view is worth sending again, and the properties that make two views different. */
interface ViewRule {
    oncePer: 'day' | 'session'
    by: readonly string[]
}

/**
 * Before you add a view, search PostHog charts and mono for queries that order
 * it against a milestone: they need the repeat after the milestone.
 * `home_checklist_viewed` is once per session for that reason. The card views
 * and `deposit_account_details_viewed` are not here at all: without repeats, 2 %
 * of the people who opened the card after their first deposit disappear.
 */
const VIEW_RULES: Readonly<Record<string, ViewRule>> = {
    [ANALYTICS_EVENTS.HOME_VIEWED]: { oncePer: 'day', by: [] },
    [ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED]: { oncePer: 'day', by: ['step'] },
    [ANALYTICS_EVENTS.HOME_CHECKLIST_VIEWED]: { oncePer: 'session', by: [] },
    [ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN]: { oncePer: 'session', by: ['source', 'channel', 'badge_code'] },
    [ANALYTICS_EVENTS.KYC_PV_VIEWED]: { oncePer: 'session', by: ['entry', 'status'] },
}

/**
 * The Activation board counts "Saw deposit details" when it happens after
 * "Opened Add money", and reads the last view of the day for it. Without the
 * repeats that step drops by 2.7 points (13-22 Dec 2026), so these keep them.
 */
function isRepeatReadPath(pathname: string): boolean {
    return pathname === '/add-money' || pathname.startsWith('/add-money/')
}

function repeatedViewKey(
    event: CaptureResult,
    isNativeBuild: boolean
): { oncePer: 'day' | 'session'; key: string } | null {
    if (event.event === '$pageview') {
        const pathname = isNativeBuild ? extractPageviewPathname(event) : null
        if (!pathname || isRepeatReadPath(pathname)) return null
        return { oncePer: 'session', key: `$pageview:${fingerprint(pathname)}` }
    }
    const rule = VIEW_RULES[event.event]
    if (!rule) return null
    const props = event.properties as EventProperties | undefined
    return {
        oncePer: rule.oncePer,
        key: [event.event, ...rule.by.map((name) => String(props?.[name] ?? ''))].join(':'),
    }
}

/** What this person already sent today. A new person, UTC day or `signup_completed` starts it over. */
interface RepeatStore {
    who: string
    sid: string
    day: string[]
    session: string[]
    counts: Record<string, number>
}

function readRepeatStore(who: string, sid: string): RepeatStore {
    const empty: RepeatStore = { who, sid, day: [], session: [], counts: {} }
    const raw = window.localStorage.getItem(REPEAT_STORE_KEY)
    if (!raw) return empty
    const stored = JSON.parse(raw) as Partial<RepeatStore> | null
    if (stored?.who !== who || !Array.isArray(stored.day)) return empty
    if (stored.sid !== sid || !Array.isArray(stored.session)) return { ...empty, day: stored.day }
    return { ...empty, day: stored.day, session: stored.session, counts: stored.counts ?? {} }
}

/** The store for this event's person, day and session, or null when PostHog has not set them. */
function repeatStoreFor(event: CaptureResult, nowMs: number): RepeatStore | null {
    const { $session_id: sid, distinct_id: distinctId } = (event.properties ?? {}) as EventProperties
    if (typeof sid !== 'string' || !sid || typeof distinctId !== 'string' || !distinctId) return null
    return readRepeatStore(fingerprint(`${distinctId}:${new Date(nowMs).toISOString().slice(0, 10)}`), sid)
}

function writeRepeatStore(store: RepeatStore): void {
    window.localStorage.setItem(REPEAT_STORE_KEY, JSON.stringify(store))
}

/**
 * Sends a repeated view once: per person and UTC day, or per session and UTC
 * day ({@link VIEW_RULES}). Native `$pageview` goes out once per path, session
 * and day; web page views are untouched.
 *
 * `signup_completed` starts over, because the signup funnel counts Home only
 * after it. Signing in does too, because the person id changes.
 *
 * Runs in `before_send`, after PostHog assigns `$session_id`. Fails open when an
 * id or `localStorage` is missing.
 */
export function suppressRepeatedView(
    event: CaptureResult | null,
    options: { isNativeBuild: boolean; now?: () => number }
): CaptureResult | null {
    if (!event) return null
    try {
        if (event.event === ANALYTICS_EVENTS.SIGNUP_COMPLETED) {
            window.localStorage.removeItem(REPEAT_STORE_KEY)
            return event
        }
        const view = repeatedViewKey(event, options.isNativeBuild)
        if (!view) return event
        const store = repeatStoreFor(event, (options.now ?? Date.now)())
        if (!store) return event
        const seen = store[view.oncePer]
        if (seen.includes(view.key)) return null
        writeRepeatStore({ ...store, [view.oncePer]: [...seen, view.key].slice(-REPEAT_STORE_MAX_KEYS) })
    } catch {
        // storage unavailable or malformed: a duplicate beats losing funnel coverage
    }
    return event
}

/*
 * The wave guard: the most times one session may send an event each day.
 * `$pageview` counts per path. Only these events can be capped, so signup,
 * identity, money and error events never are.
 *
 * Ops change a cap without a release: the JSON payload of the
 * `event-session-caps` flag is `{ "<event>": <cap> }`, and 0 stops the event.
 * The sampled performance events have no default cap, because a cap biases the
 * volume their `sample_rate` stands for; cap them only during a wave.
 *
 * A page sends its first `$pageview` before the flags load, so the flag cannot
 * stop that one. The PostHog filter "Drop unread events (cost)" can.
 */
export const EVENT_SESSION_CAPS_FLAG = 'event-session-caps'

type EventCaps = Readonly<Record<string, number>>

const DEFAULT_EVENT_SESSION_CAPS: EventCaps = {
    $pageview: 10,
    $web_vitals: Infinity,
    [ANALYTICS_EVENTS.API_REQUEST_COMPLETED]: Infinity,
    [ANALYTICS_EVENTS.SCREEN_TRANSITION_COMPLETED]: Infinity,
}

let eventSessionCaps = DEFAULT_EVENT_SESSION_CAPS

/** The default caps, changed by the flag payload. An unlisted event, or a cap that is not a whole number, is ignored. */
export function eventSessionCapsFrom(payload: unknown): EventCaps {
    if (!payload || typeof payload !== 'object') return DEFAULT_EVENT_SESSION_CAPS
    const overrides = Object.entries(payload).filter(
        ([name, cap]) => Object.hasOwn(DEFAULT_EVENT_SESSION_CAPS, name) && Number.isInteger(cap) && cap >= 0
    )
    return { ...DEFAULT_EVENT_SESSION_CAPS, ...Object.fromEntries(overrides) }
}

/** Reads the caps each time flags load or reload. Until then the defaults apply. */
export function trackEventSessionCaps(ph: Pick<PostHog, 'onFeatureFlags' | 'getFeatureFlagResult'>): void {
    ph.onFeatureFlags(() => {
        eventSessionCaps = eventSessionCapsFrom(
            ph.getFeatureFlagResult(EVENT_SESSION_CAPS_FLAG, { send_event: false })?.payload
        )
    })
}

/** Drops a listed event once its session reached the cap. Runs last in `before_send`, so it counts only sent events. */
export function capSessionEvent(
    event: CaptureResult | null,
    options: { caps?: EventCaps; now?: () => number } = {}
): CaptureResult | null {
    if (!event) return null
    const cap = (options.caps ?? eventSessionCaps)[event.event]
    if (cap === undefined || cap === Infinity) return event
    if (cap === 0) return null
    try {
        const store = repeatStoreFor(event, (options.now ?? Date.now)())
        if (!store) return event
        const pathname = event.event === '$pageview' ? extractPageviewPathname(event) : null
        if (pathname && isRepeatReadPath(pathname)) return event
        const key = pathname ? `${event.event}:${fingerprint(pathname)}` : event.event
        const sent = store.counts[key] ?? 0
        if (sent >= cap) return null
        writeRepeatStore({ ...store, counts: { ...store.counts, [key]: sent + 1 } })
    } catch {
        // storage unavailable or malformed: send it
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
