import { normalizeVersion } from './version'
import { DEFAULT_CATALOGUE, DEFAULT_SETTINGS } from './catalogue'
import type {
    AskId,
    AttentionAsk,
    Decision,
    DecisionTrace,
    InterruptBudget,
    JourneyState,
    Ledger,
    LedgerEntry,
    Session,
    Tier,
    Verdict,
    ZonePick,
} from './types'

const DAY_MS = 24 * 60 * 60 * 1000

/** the Home push ask and announcements never fire on a user's first visits */
export const QUIET_SESSION_MIN_COUNT = DEFAULT_SETTINGS.quietSessionMinCount
/** days between two announcement interrupts */
export const ANNOUNCEMENT_COOLDOWN_DAYS = DEFAULT_SETTINGS.announcementCooldownDays
/** a card may hold the zone this many sessions in a row before yielding one (T3+) */
export const DEFAULT_MAX_CONSECUTIVE_SESSIONS = DEFAULT_SETTINGS.maxConsecutiveSessions

const DEFAULT_BUDGET = Object.fromEntries(DEFAULT_CATALOGUE.map((ask) => [ask.tier, ask.policy.interrupt])) as Record<
    Tier,
    InterruptBudget
>

export const budgetOf = (ask: AttentionAsk): InterruptBudget => ask.policy.interrupt ?? DEFAULT_BUDGET[ask.tier]

const byPriority = (a: AttentionAsk, b: AttentionAsk) => a.tier - b.tier || a.rank - b.rank

/**
 * Whether the ledger keeps this ask quiet right now. A snooze holds until its
 * date; a dismissal holds forever unless the policy gives it an expiry. Both
 * are tied to the version they were recorded for: a new legal document or a
 * new rejection code re-arms the ask.
 */
export function isSilenced(ask: AttentionAsk, entry: LedgerEntry | undefined, state: JourneyState): boolean {
    if (!entry) return false
    const version = ask.version?.(state)
    if (
        version !== undefined &&
        entry.version !== undefined &&
        normalizeVersion(entry.version) !== normalizeVersion(version)
    )
        return false
    if (entry.snoozedUntil && Date.parse(entry.snoozedUntil) > state.now) return true
    if (entry.dismissedAt) {
        const expiry = ask.policy.expiryDays
        if (expiry === undefined) return true
        const dismissed = Math.min(state.now, Date.parse(entry.dismissedAt))
        return Number.isFinite(dismissed) && state.now - dismissed < expiry * DAY_MS
    }
    return false
}

/**
 * shown less than `showCooldownDays` ago: an unanswered show (the app killed mid-prompt) still counts.
 * app-only on purpose: the api's decide.ts mirror lacks it, so only an ask the server never ranks (its
 * APP_VERSIONED_ASKS) may set it. a server-ranked ask needs the field in the api catalogue and mirror first.
 */
function inShowCooldown(ask: AttentionAsk, entry: LedgerEntry | undefined, state: JourneyState): boolean {
    if (ask.showCooldownDays === undefined) return false
    const last = Math.max(...(entry?.shownAt ?? []).map(Date.parse).filter(Number.isFinite))
    return state.now - last < ask.showCooldownDays * DAY_MS
}

/** Off Home, Home-only asks (and zone-only asks) cannot open or anchor, so they never hold off-Home interrupts. */
const activeOnRoute = (other: AttentionAsk, state: JourneyState, session: Session): boolean =>
    session.route === 'home' ||
    (other.surfaces.includes('interrupt') &&
        (other.policy.routes ?? 'home') === 'any' &&
        (!other.policy.surfaceWhen?.interrupt || other.policy.surfaceWhen.interrupt(state)))

/**
 * Every ask that outranks this one and can act on this route has settled, or the deadline passed.
 * Rank counts too: a fast arrival check must not open before the terms because consent status is slower.
 */
function higherPrioritySettled(
    ask: AttentionAsk,
    asks: readonly AttentionAsk[],
    verdicts: Partial<Record<AskId, Verdict>>,
    state: JourneyState,
    session: Session
): boolean {
    if (session.settleDeadlinePassed) return true
    return !asks.some(
        (other) =>
            byPriority(other, ask) < 0 && verdicts[other.id] === 'unknown' && activeOnRoute(other, state, session)
    )
}

function lastInterruptOfTier(tier: Tier, asks: readonly AttentionAsk[], ledger: Ledger): number | null {
    let latest: number | null = null
    for (const ask of asks) {
        if (ask.tier !== tier) continue
        for (const iso of ledger[ask.id]?.shownAt ?? []) {
            const at = Date.parse(iso)
            if (Number.isFinite(at) && (latest === null || at > latest)) latest = at
        }
    }
    return latest
}

function interruptRefusal(
    ask: AttentionAsk,
    asks: readonly AttentionAsk[],
    verdicts: Partial<Record<AskId, Verdict>>,
    ledger: Ledger,
    session: Session,
    state: JourneyState,
    zoneIdle: boolean
): string | null {
    if (!ask.surfaces.includes('interrupt')) return 'no interrupt surface'
    if (ask.policy.surfaceWhen?.interrupt && !ask.policy.surfaceWhen.interrupt(state)) return 'surface condition'
    const routes = ask.policy.routes ?? 'home'
    if (routes === 'home' && session.route !== 'home') return 'route'
    if ((ask.policy.minSessions ?? 0) > session.count) return 'too early'
    if (!higherPrioritySettled(ask, asks, verdicts, state, session)) return 'higher priority unsettled'
    const shownT1 = session.interruptsThisSession.some((id) => asks.find((a) => a.id === id)?.tier === 1)
    switch (budgetOf(ask)) {
        case 'always':
            return null
        case 'never':
            return 'budget: never interrupts'
        case 'session':
            if (shownT1) return 'budget: a T1 interrupt already fired this session'
            if (session.interruptsThisSession.length) return 'budget: one interrupt per session'
            return null
        case 'quiet': {
            if (session.interruptsThisSession.length) return 'budget: one interrupt per session'
            if (session.count < (state.attentionSettings?.quietSessionMinCount ?? QUIET_SESSION_MIN_COUNT))
                return 'budget: first sessions'
            if (!zoneIdle) return 'budget: zone not idle'
            const last = lastInterruptOfTier(ask.tier, asks, ledger)
            if (
                last !== null &&
                state.now - last <
                    (state.attentionSettings?.announcementCooldownDays ?? ANNOUNCEMENT_COOLDOWN_DAYS) * DAY_MS
            )
                return 'budget: cooldown'
            return null
        }
    }
}

/** The ask has a Home card, and this device can show it. */
const canTakeZone = (ask: AttentionAsk, state: JourneyState): boolean =>
    ask.surfaces.includes('zone') && (!ask.policy.surfaceWhen?.zone || ask.policy.surfaceWhen.zone(state))

/** Never shown first, then the oldest show; rank breaks ties (the list is in priority order). */
function leastRecentlyShown(asks: readonly AttentionAsk[], ledger: Ledger): AttentionAsk | undefined {
    let best: AttentionAsk | undefined
    for (const ask of asks) {
        const last = ledger[ask.id]?.lastSessionShown ?? -1
        if (!best || last < (ledger[best.id]?.lastSessionShown ?? -1)) best = ask
    }
    return best
}

/** A T3+ card that held the zone for its allowed run yields for one session. */
function isFatigued(ask: AttentionAsk, entry: LedgerEntry | undefined, session: Session, state: JourneyState): boolean {
    if (ask.tier < 3 || !entry?.lastSessionShown) return false
    const max =
        ask.policy.maxConsecutiveSessions ??
        state.attentionSettings?.maxConsecutiveSessions ??
        DEFAULT_MAX_CONSECUTIVE_SESSIONS
    return entry.lastSessionShown === session.count - 1 && (entry.consecutiveSessions ?? 0) >= max
}

/**
 * The one decision. Pure: the same inputs always give the same answer, so
 * every collision the app can produce is one row in a table test, and the
 * API can run the same function for push and email later.
 */
export function decide(state: JourneyState, asks: readonly AttentionAsk[], ledger: Ledger, session: Session): Decision {
    const sorted = [...asks].sort(byPriority)
    const verdicts: Partial<Record<AskId, Verdict>> = {}
    for (const ask of sorted) verdicts[ask.id] = ask.eligible(state)

    // the open interrupt is exempt, so recording its own show does not close it
    const cooled = (ask: AttentionAsk) => ask.id !== session.openInterrupt && inShowCooldown(ask, ledger[ask.id], state)
    const live = sorted.filter(
        (ask) =>
            verdicts[ask.id] === 'show' &&
            !session.crashed?.includes(ask.id) &&
            !isSilenced(ask, ledger[ask.id], state) &&
            !cooled(ask)
    )
    const trace: DecisionTrace = { verdicts, candidates: live.map((ask) => ask.id), reasons: {} }
    for (const ask of sorted) if (verdicts[ask.id] === 'show' && cooled(ask)) trace.reasons[ask.id] = 'show cooldown'

    // an open interrupt stays until the user answers it or it stops being eligible
    const open = session.openInterrupt
    const openStillLive = open !== null && live.some((ask) => ask.id === open)

    if (session.gateUp) {
        return { interrupt: null, zone: null, inline: null, banner: null, suspended: true, trace }
    }

    const zoneIdle = !live.some((ask) => ask.tier <= 5 && canTakeZone(ask, state))

    // the to-do list holds Home: only a strictly higher tier may overlay it, as a card or an interrupt
    const anchor = live.find((ask) => ask.policy.anchorsHome) ?? null

    let interrupt: AskId | null = openStillLive ? open : null
    for (const ask of live) {
        if (interrupt) {
            if (ask.id !== interrupt) trace.reasons[ask.id] = 'an interrupt is open'
            continue
        }
        if (session.busy) {
            trace.reasons[ask.id] = 'busy'
            continue
        }
        const heldByAnchor =
            !!anchor &&
            session.route === 'home' &&
            ask.surfaces.includes('interrupt') &&
            ask.tier >= anchor.tier &&
            !ask.policy.overAnchor
        const refusal = heldByAnchor
            ? 'held by the to-do list'
            : interruptRefusal(ask, sorted, verdicts, ledger, session, state, zoneIdle)
        if (refusal) trace.reasons[ask.id] = refusal
        else interrupt = ask.id
    }

    const zone = pickZone(live, sorted, verdicts, ledger, session, state, interrupt, anchor)
    let inline: Decision['inline'] = null
    for (const ask of live) {
        if (ask.id === interrupt || !ask.surfaces.includes('inline')) continue
        const slot = session.slots.find((slot) => ask.slots?.includes(slot.id))
        if (!slot) {
            trace.reasons[ask.id] = 'no slot on screen'
            continue
        }
        if (ask.policy.slotWhen && !ask.policy.slotWhen(state, slot.context)) {
            trace.reasons[ask.id] = 'slot condition'
            continue
        }
        if (!inline) inline = { id: ask.id, slot: slot.id }
    }
    const banner = live.find((ask) => ask.surfaces.includes('banner'))?.id ?? null
    return { interrupt, zone, inline, banner, suspended: session.busy, trace }
}

function pickZone(
    live: readonly AttentionAsk[],
    sorted: readonly AttentionAsk[],
    verdicts: Partial<Record<AskId, Verdict>>,
    ledger: Ledger,
    session: Session,
    state: JourneyState,
    interrupt: AskId | null,
    anchor: AttentionAsk | null
): ZonePick | null {
    if (session.route !== 'home') return null
    const candidates = live.filter(
        (ask) =>
            ask.id !== interrupt &&
            canTakeZone(ask, state) &&
            (!anchor || ask.id === anchor.id || ask.tier < anchor.tier)
    )
    const fresh = candidates.filter((ask) => !isFatigued(ask, ledger[ask.id], session, state))
    // the top card keeps Home unless it is resting; then the yield goes to the card shown least
    // recently, so a third live card cannot starve behind the top two. Every card resting: the top one again.
    // A yield card already booked this session keeps the zone, or booking it would re-decide.
    const pick =
        fresh[0] === candidates[0]
            ? candidates[0]
            : (fresh.find((ask) => ledger[ask.id]?.lastSessionShown === session.count) ??
              leastRecentlyShown(fresh, ledger) ??
              candidates[0])
    // no flash of a lower card while a higher one is still loading
    const higherUnknown = sorted.some(
        (ask) => canTakeZone(ask, state) && verdicts[ask.id] === 'unknown' && (!pick || byPriority(ask, pick) < 0)
    )
    if (higherUnknown && !session.settleDeadlinePassed) return null
    if (pick && anchor && pick.id !== anchor.id) return { id: pick.id, mode: 'ask', underlay: anchor.id }
    if (pick) return { id: pick.id, mode: 'ask' }
    const pending = sorted.find((ask) => verdicts[ask.id] === 'pending' && ask.surfaces.includes('zone'))
    return pending ? { id: pending.id, mode: 'status' } : null
}
