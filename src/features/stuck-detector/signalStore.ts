'use client'

import type { VerifyStep } from '@/features/paperwork-verification/paperworkVerification.utils'
import { isAddMoneyPickerPath, isBankDepositPath } from './routeJourney'
import { subscribeStuckSignals, type StuckSignalKind } from './signalTap'
import type { PasskeyStepState, StuckCheckpointSignal, StuckSessionFlags, StuckStep } from './types'

const RAGE_WINDOW_MS = 1_500
const RAGE_RADIUS_PX = 28
const RAGE_CLICK_COUNT = 3
/** Reset session-scoped flags and nudge caps after 30 minutes away (native documents live up to 12h). */
export const SESSION_RESET_IDLE_MS = 30 * 60_000

export interface StuckRuntimeSnapshot {
    pathname: string
    /** Accumulated active visible dwell on the current screen/step (ms; paused while document is hidden). */
    activeDwellMs: number
    /** Accumulated active visible dwell since the latest passkey cancel/failure on the current step (ms). */
    activeDwellSincePasskeyCancelMs: number
    /** Accumulated active visible idle time since last interaction (ms; paused while document is hidden). */
    activeIdleMs: number
    /** Monotonic wall-clock timestamp of the last processed tick, activity, or visibility resume. */
    lastTickAt: number
    /** Wall-clock timestamp of last user interaction (used only to detect 30-min session boundary). */
    lastWallInteractionAt: number
    isDocumentVisible: boolean
    isDepositDetailsStep: boolean
    /** Last bank-deposit corridor visited inside `/add-money/*` so picker round-trips still count corridor bounces. */
    lastDepositCorridorPath: string | null
    flags: StuckSessionFlags
    /** Session-wide factual friction flag (shared identically by both control and treatment arms). */
    hadSessionFriction: boolean
    /** Session-wide flag set on leaving bank details (>=10s dwell, verified $0 balance); identical in both arms. */
    seenDepositDetailsUnfundedInSession: boolean
    localVerifyAttempts: number
    passkeyCancelCount: number
    corridorSwitchCount: number
    errorRetryCount: number
    passkeyStepState: PasskeyStepState
    isFlowBusy: boolean
    sessionNudgeShown: boolean
    sessionWhimsyShown: boolean
    /** Key (`pathname:surface`) of the currently visible impression so marking the session cap never unmounts the active buddy mid-visit. */
    activeImpressionKey: string | null
    lastErrorCode: string | null
    /** `pathname:step` of the step on screen; a new key is a new visit. */
    stepKey: string
    /** Visits to each step this session, by `stepKey`. */
    stepVisitCounts: Record<string, number>
    /** Which visit to the current step this is (1 = first) in the session. */
    visitOrdinal: number
    /** Taps and key presses since the current step opened (scrolling does not count). */
    interactionCount: number
    /** Copy or share taps on the transfer details since they opened. */
    detailsCopyCount: number
    /** Wall-clock time of the latest copy anywhere (0 = none): the helper stays away while the user copies. */
    lastCopyAtMs: number
    /** The deposit account gate refused the user this session. */
    gateBlockedSeen: boolean
    /** A screen showed a refused or unavailable bank rail this session. */
    railUnavailableShown: boolean
    /** The mascot landed at least once this session (treatment only). */
    helperShownInSession: boolean
    /** Closes of the ID photo capture without a submit on `/verify`; a submit or leaving `/verify` clears it. */
    idCaptureClosedCount: number
    /** Accumulated active visible dwell since the latest ID capture close (ms). */
    activeDwellSinceIdCloseMs: number
    /** Back taps inside add money; leaving add money clears it. */
    addMoneyBackCount: number
    /** A held account's details screen is open (`DepositAccountDetailsScreen`); rows only, no rule (R8). */
    accountDetailsActive: boolean
    /** The Verify flow's current step, reported by the flow. */
    verifyStep: StuckStep | null
    /** Bumped every time state mutates so `useSyncExternalStore` re-renders cleanly. */
    version: number
}

const initialFlags = (): StuckSessionFlags => ({
    appError: false,
    rageTaps: false,
    moneyFailed: false,
    kycBlocked: false,
})

const createInitialState = (now = Date.now()): StuckRuntimeSnapshot => ({
    pathname: '',
    activeDwellMs: 0,
    activeDwellSincePasskeyCancelMs: 0,
    activeIdleMs: 0,
    lastTickAt: now,
    lastWallInteractionAt: now,
    isDocumentVisible: true,
    isDepositDetailsStep: false,
    lastDepositCorridorPath: null,
    flags: initialFlags(),
    hadSessionFriction: false,
    seenDepositDetailsUnfundedInSession: false,
    localVerifyAttempts: 0,
    passkeyCancelCount: 0,
    corridorSwitchCount: 0,
    errorRetryCount: 0,
    passkeyStepState: 'inactive',
    isFlowBusy: false,
    sessionNudgeShown: false,
    sessionWhimsyShown: false,
    activeImpressionKey: null,
    lastErrorCode: null,
    stepKey: '',
    stepVisitCounts: {},
    visitOrdinal: 0,
    interactionCount: 0,
    detailsCopyCount: 0,
    lastCopyAtMs: 0,
    gateBlockedSeen: false,
    railUnavailableShown: false,
    helperShownInSession: false,
    idCaptureClosedCount: 0,
    activeDwellSinceIdCloseMs: 0,
    addMoneyBackCount: 0,
    accountDetailsActive: false,
    verifyStep: null,
    version: 0,
})

const VERIFY_STEP_LABEL: Record<VerifyStep | 'intro', StuckStep> = {
    intro: 'verify_intro',
    purpose: 'verify_purpose',
    work: 'verify_work',
    money: 'verify_money',
    birth: 'verify_birth',
    address: 'verify_address',
    phone: 'verify_phone',
    declarations: 'verify_declarations',
    tax: 'verify_tax',
    cpfRecord: 'verify_cpf_record',
    'bridge-terms': 'verify_bridge_terms',
    id: 'verify_id',
    review: 'verify_review',
    verified: 'verify_verified',
    'address-proof': 'verify_address_proof',
}

const onVerify = (pathname: string) => pathname === '/verify' || pathname.startsWith('/verify/')
const inAddMoneyPath = (pathname: string) => pathname === '/add-money' || pathname.startsWith('/add-money/')

/** The step inside a route: bank details and the passkey prompt are steps of their own. */
export function stuckStepOf(
    snapshot: Pick<
        StuckRuntimeSnapshot,
        'pathname' | 'isDepositDetailsStep' | 'accountDetailsActive' | 'passkeyStepState' | 'verifyStep'
    >
): StuckStep {
    if (snapshot.isDepositDetailsStep) return 'deposit_details'
    if (snapshot.accountDetailsActive) return 'account_details'
    if (snapshot.passkeyStepState === 'ready') return 'passkey'
    if (snapshot.passkeyStepState === 'dedicated_help') return 'passkey_help'
    if (snapshot.verifyStep && onVerify(snapshot.pathname)) return snapshot.verifyStep
    if (isAddMoneyPickerPath(snapshot.pathname)) return 'picker'
    return 'screen'
}

/**
 * Opens a new step visit when the route or step changed: counts the visit and restarts the per-step clocks and
 * counters, so dwell on bank details never includes the amount step on the same route.
 */
function withStepEntry(next: StuckRuntimeSnapshot): StuckRuntimeSnapshot {
    if (!next.pathname) return next
    const key = `${next.pathname}:${stuckStepOf(next)}`
    if (key === next.stepKey) return next
    const visits = (next.stepVisitCounts[key] ?? 0) + 1
    return {
        ...next,
        stepKey: key,
        stepVisitCounts: { ...next.stepVisitCounts, [key]: visits },
        visitOrdinal: visits,
        interactionCount: 0,
        detailsCopyCount: 0,
        activeDwellMs: 0,
    }
}

let state: StuckRuntimeSnapshot = createInitialState()
const subscribers = new Set<() => void>()
const recentClicks: Array<{ target: EventTarget | null; x: number; y: number; at: number }> = []
const busySources = new Set<string>()
let subscribedToTap = false

function notify(): void {
    state = { ...state, version: state.version + 1 }
    subscribers.forEach((fn) => fn())
}

type CheckpointSignalListener = (signal: StuckCheckpointSignal, snapshot: StuckRuntimeSnapshot) => void
const checkpointSignalListeners = new Set<CheckpointSignalListener>()

/**
 * One checkpoint row per signal, with the state right after it. Announced per signal, not read from a render,
 * so two signals in one task still give two rows. Delivered in a microtask: signals can arrive inside PostHog's
 * `before_send`, and the row is itself a PostHog capture.
 */
export function subscribeCheckpointSignals(listener: CheckpointSignalListener): () => void {
    checkpointSignalListeners.add(listener)
    return () => {
        checkpointSignalListeners.delete(listener)
    }
}

function announceCheckpointSignal(signal: StuckCheckpointSignal): void {
    const snapshot = state
    queueMicrotask(() => {
        checkpointSignalListeners.forEach((listener) => {
            try {
                listener(signal, snapshot)
            } catch {
                // a logging failure never breaks the caller
            }
        })
    })
}

function handleTapSignal(kind: StuckSignalKind, eventName: string): void {
    const nextFlags = { ...state.flags }
    let passkeyCancelCount = state.passkeyCancelCount
    let activeDwellSincePasskeyCancelMs = state.activeDwellSincePasskeyCancelMs
    let errorRetryCount = state.errorRetryCount
    let hadSessionFriction = state.hadSessionFriction
    let lastErrorCode = state.lastErrorCode
    let gateBlockedSeen = state.gateBlockedSeen
    let idCaptureClosedCount = state.idCaptureClosedCount
    let activeDwellSinceIdCloseMs = state.activeDwellSinceIdCloseMs
    let addMoneyBackCount = state.addMoneyBackCount
    let rowSignal: StuckCheckpointSignal | null = null

    switch (kind) {
        case 'appError':
            nextFlags.appError = true
            lastErrorCode = eventName
            // Every Sentry error is mirrored into PostHog as `$exception`, including background errors the user never
            // saw. Only errors shown to the user count as a retry or as session friction.
            if (eventName !== '$exception') {
                hadSessionFriction = true
                errorRetryCount += 1
            }
            break
        case 'moneyFailed':
            nextFlags.moneyFailed = true
            hadSessionFriction = true
            errorRetryCount += 1
            lastErrorCode = eventName
            rowSignal = 'money_failed'
            break
        case 'kycBlocked':
            nextFlags.kycBlocked = true
            hadSessionFriction = true
            lastErrorCode = eventName
            break
        case 'passkeyCancel':
            // Ignore login-screen or non-passkey-step errors so a failed login on `/setup`
            // never leaks into `setup_passkey` at 0 s when the user later reaches passkey creation.
            if (state.passkeyStepState !== 'inactive') {
                passkeyCancelCount += 1
                activeDwellSincePasskeyCancelMs = 0
                lastErrorCode = eventName
                rowSignal = 'passkey_cancel'
            }
            break
        case 'gateBlocked':
            gateBlockedSeen = true
            break
        case 'idCaptureClosed':
            idCaptureClosedCount += 1
            activeDwellSinceIdCloseMs = 0
            rowSignal = 'id_capture_closed'
            break
        case 'idCaptureSubmitted':
            idCaptureClosedCount = 0
            activeDwellSinceIdCloseMs = 0
            break
        case 'addMoneyBack':
            addMoneyBackCount += 1
            break
        case 'rageClick':
            nextFlags.rageTaps = true
            break
    }

    state = {
        ...state,
        flags: nextFlags,
        hadSessionFriction,
        passkeyCancelCount,
        activeDwellSincePasskeyCancelMs,
        errorRetryCount,
        lastErrorCode,
        gateBlockedSeen,
        idCaptureClosedCount,
        activeDwellSinceIdCloseMs,
        addMoneyBackCount,
    }
    notify()
    if (rowSignal) announceCheckpointSignal(rowSignal)
}

function ensureTapSubscription(): void {
    if (subscribedToTap) return
    subscribedToTap = true
    subscribeStuckSignals(handleTapSignal)
}

export function subscribeStuckRuntime(listener: () => void): () => void {
    ensureTapSubscription()
    subscribers.add(listener)
    return () => {
        subscribers.delete(listener)
    }
}

export function getStuckRuntimeSnapshot(): StuckRuntimeSnapshot {
    ensureTapSubscription()
    return state
}

function maybeResetStaleSession(now: number): void {
    if (now - state.lastWallInteractionAt < SESSION_RESET_IDLE_MS) return
    recentClicks.length = 0
    state = withStepEntry({
        ...createInitialState(now),
        pathname: state.pathname,
        isDocumentVisible: state.isDocumentVisible,
        isDepositDetailsStep: state.isDepositDetailsStep,
        passkeyStepState: state.passkeyStepState,
        isFlowBusy: busySources.size > 0,
        verifyStep: state.verifyStep,
        accountDetailsActive: state.accountDetailsActive,
        version: state.version,
    })
}

export function setStuckRoute(pathname: string, now = Date.now()): void {
    maybeResetStaleSession(now)
    if (state.pathname === pathname) return

    const inAddMoney = pathname === '/add-money' || pathname.startsWith('/add-money/')
    const enteringBankCorridor = isBankDepositPath(pathname)
    let nextCorridorSwitchCount = inAddMoney ? state.corridorSwitchCount : 0
    let nextLastCorridor = inAddMoney ? state.lastDepositCorridorPath : null

    if (enteringBankCorridor) {
        if (state.lastDepositCorridorPath && state.lastDepositCorridorPath !== pathname) {
            nextCorridorSwitchCount += 1
        }
        nextLastCorridor = pathname
    }

    recentClicks.length = 0
    state = withStepEntry({
        ...state,
        pathname,
        activeDwellMs: 0,
        activeDwellSincePasskeyCancelMs: 0,
        activeIdleMs: 0,
        lastTickAt: now,
        lastWallInteractionAt: now,
        corridorSwitchCount: nextCorridorSwitchCount,
        lastDepositCorridorPath: nextLastCorridor,
        localVerifyAttempts: pathname === '/verify' || pathname.startsWith('/verify/') ? state.localVerifyAttempts : 0,
        passkeyCancelCount: pathname === '/setup' || pathname.startsWith('/setup/') ? state.passkeyCancelCount : 0,
        idCaptureClosedCount: onVerify(pathname) ? state.idCaptureClosedCount : 0,
        activeDwellSinceIdCloseMs: 0,
        addMoneyBackCount: inAddMoneyPath(pathname) ? state.addMoneyBackCount : 0,
        errorRetryCount: 0,
        activeImpressionKey: null,
        // Screen-scoped error flags reset on route change so a failure on one screen never follows the user to another.
        flags: {
            appError: false,
            rageTaps: false,
            moneyFailed: false,
            kycBlocked: state.flags.kycBlocked,
        },
    })
    notify()
}

/** Called on `visibilitychange`: pauses active dwell/idle clocks while the user is in another app (e.g. bank app). */
const advancePasskeyCancelDwell = (current: StuckRuntimeSnapshot, delta: number): number => {
    if (current.passkeyCancelCount <= 0) return 0
    return current.passkeyStepState === 'ready'
        ? current.activeDwellSincePasskeyCancelMs + delta
        : current.activeDwellSincePasskeyCancelMs
}

export function setStuckDocumentVisible(visible: boolean, now = Date.now()): void {
    if (state.isDocumentVisible === visible) return
    if (visible) {
        maybeResetStaleSession(now)
        state = {
            ...state,
            isDocumentVisible: true,
            lastTickAt: now,
        }
    } else {
        const delta = Math.max(0, Math.min(now - state.lastTickAt, 30_000))
        state = {
            ...state,
            isDocumentVisible: false,
            activeDwellMs: state.activeDwellMs + delta,
            activeDwellSincePasskeyCancelMs: advancePasskeyCancelDwell(state, delta),
            activeDwellSinceIdCloseMs: state.idCaptureClosedCount > 0 ? state.activeDwellSinceIdCloseMs + delta : 0,
            activeIdleMs: state.activeIdleMs + delta,
            lastTickAt: now,
        }
    }
    notify()
}

/**
 * Resets active idle timer on any real activity (`click`, `keydown`, `input`, `scroll`, `touchmove`)
 * while preserving elapsed visible dwell time (never drops dwell accrued since `lastTickAt`).
 */
export function noteUserActivity(now = Date.now()): void {
    maybeResetStaleSession(now)
    const delta = state.isDocumentVisible ? Math.max(0, Math.min(now - state.lastTickAt, 30_000)) : 0
    state = {
        ...state,
        activeDwellMs: state.activeDwellMs + delta,
        activeDwellSincePasskeyCancelMs: advancePasskeyCancelDwell(state, delta),
        activeDwellSinceIdCloseMs: state.idCaptureClosedCount > 0 ? state.activeDwellSinceIdCloseMs + delta : 0,
        activeIdleMs: 0,
        lastWallInteractionAt: now,
        lastTickAt: now,
    }
}

/**
 * Same-element rapid `click` detector (ignores scroll flicks and `data-stuck-ignore` elements).
 * Complements PostHog `$rageclick` from `signalTap.ts`.
 */
export function noteElementClick(
    target: EventTarget | null,
    x: number,
    y: number,
    ignored: boolean,
    now = Date.now()
): void {
    noteUserActivity(now)
    // The helper's own controls exist only in treatment: counting them would make the arms differ.
    if (ignored || !target) return
    state = { ...state, interactionCount: state.interactionCount + 1 }
    recentClicks.push({ target, x, y, at: now })
    while (recentClicks.length > 0 && now - recentClicks[0].at > RAGE_WINDOW_MS) {
        recentClicks.shift()
    }
    const cluster = recentClicks.filter((c) => c.target === target && Math.hypot(c.x - x, c.y - y) <= RAGE_RADIUS_PX)
    if (cluster.length >= RAGE_CLICK_COUNT && !state.flags.rageTaps) {
        state = { ...state, flags: { ...state.flags, rageTaps: true } }
        notify()
    }
}

/** A key press: activity, and one interaction for the checkpoint. */
export function noteUserInteraction(now = Date.now()): void {
    noteUserActivity(now)
    state = { ...state, interactionCount: state.interactionCount + 1 }
}

/** A successful copy on the current step (S1, R4): the transfer details, a crypto address, anything copyable. */
export function noteStuckCopy(now = Date.now()): void {
    state = { ...state, detailsCopyCount: state.detailsCopyCount + 1, lastCopyAtMs: now }
    notify()
}

/** A copy from a text selection (long press, Ctrl+C): the user is copying, but it is not a copy-button tap. */
export function noteStuckSelectionCopy(now = Date.now()): void {
    state = { ...state, lastCopyAtMs: now }
    notify()
}

/** The held-account details screen (`/add-money?method=bank&corridor=X&step=details`) reports itself (R8). */
export function setStuckAccountDetailsActive(active: boolean, now = Date.now()): void {
    if (state.accountDetailsActive === active) return
    state = withStepEntry({ ...state, accountDetailsActive: active, lastTickAt: now })
    notify()
}

/** The Verify flow reports its step, so Verify rows describe one screen each (rules v2, R2). */
export function setStuckVerifyStep(step: VerifyStep | 'intro' | null, now = Date.now()): void {
    const next = step ? VERIFY_STEP_LABEL[step] : null
    if (state.verifyStep === next) return
    // Leaving the ID step ends the capture attempt: an approval that skips the submit event must not keep
    // the close count armed on the next Verify step (Chip on #4434).
    const leftIdStep = state.verifyStep === 'verify_id' && next !== 'verify_id'
    state = withStepEntry({
        ...state,
        verifyStep: next,
        lastTickAt: now,
        ...(leftIdStep ? { idCaptureClosedCount: 0, activeDwellSinceIdCloseMs: 0 } : {}),
    })
    notify()
}

/** A screen showed a refused or unavailable bank rail (S3). */
export function noteRailUnavailableShown(): void {
    if (state.railUnavailableShown) return
    state = { ...state, railUnavailableShown: true }
    notify()
}

/** The mascot landed: every later checkpoint this session measures the helper, not the user alone. */
export function markHelperLanded(): void {
    if (state.helperShownInSession) return
    state = { ...state, helperShownInSession: true }
    notify()
}

/** Advances active visible dwell and idle clocks; no-ops while document is hidden. */
export function evaluateIdleTick(now = Date.now()): void {
    if (!state.isDocumentVisible) {
        state = { ...state, lastTickAt: now }
        return
    }
    maybeResetStaleSession(now)
    const delta = Math.max(0, Math.min(now - state.lastTickAt, 30_000))
    if (delta === 0) return
    state = {
        ...state,
        activeDwellMs: state.activeDwellMs + delta,
        activeDwellSincePasskeyCancelMs: advancePasskeyCancelDwell(state, delta),
        activeDwellSinceIdCloseMs: state.idCaptureClosedCount > 0 ? state.activeDwellSinceIdCloseMs + delta : 0,
        activeIdleMs: state.activeIdleMs + delta,
        lastTickAt: now,
    }
    notify()
}

export function noteLocalVerifyFieldError(attemptsOnField: number): void {
    state = {
        ...state,
        localVerifyAttempts: Math.max(state.localVerifyAttempts, attemptsOnField),
        flags: { ...state.flags, kycBlocked: true },
        hadSessionFriction: true,
        lastErrorCode: 'verify_field_error',
    }
    notify()
    announceCheckpointSignal('verify_field_error')
}

/** Resets local verify error attempts when the field becomes valid or the step advances. */
export function clearLocalVerifyFieldError(): void {
    if (state.localVerifyAttempts === 0) return
    state = { ...state, localVerifyAttempts: 0 }
    notify()
}

export function setDepositDetailsStepActive(active: boolean, now = Date.now()): void {
    if (state.isDepositDetailsStep === active) return
    // Entering or leaving the details opens a new step visit, which restarts dwell, so loading, ToS and
    // amount time never count toward the details.
    state = withStepEntry({
        ...state,
        isDepositDetailsStep: active,
        lastTickAt: now,
    })
    notify()
}

export function markSeenDepositDetailsUnfundedInSession(): void {
    if (state.seenDepositDetailsUnfundedInSession) return
    state = { ...state, seenDepositDetailsUnfundedInSession: true }
    notify()
}

export function setPasskeyStepState(nextState: PasskeyStepState, now = Date.now()): void {
    if (state.passkeyStepState === nextState) return
    // A new step visit restarts dwell, so earlier `/setup` steps never count toward the passkey step.
    // Leaving the passkey step (`inactive`) clears prior cancel counts/clocks so returning starts fresh.
    const leftPasskeyStep = nextState === 'inactive'
    state = withStepEntry({
        ...state,
        passkeyStepState: nextState,
        lastTickAt: now,
        ...(leftPasskeyStep ? { passkeyCancelCount: 0, activeDwellSincePasskeyCancelMs: 0 } : {}),
    })
    notify()
}

/** Source-keyed busy latch so concurrent passkey/send/withdraw flows never clobber one another. */
export function setStuckFlowBusy(isBusy: boolean, sourceKey = 'default'): void {
    if (isBusy) busySources.add(sourceKey)
    else busySources.delete(sourceKey)
    const nextBusy = busySources.size > 0
    if (state.isFlowBusy === nextBusy) return
    state = { ...state, isFlowBusy: nextBusy }
    notify()
}

export function markSessionNudgeShown(impressionKey?: string): void {
    const nextKey = impressionKey ?? null
    if (state.sessionNudgeShown && state.activeImpressionKey === nextKey) return
    state = { ...state, sessionNudgeShown: true, activeImpressionKey: nextKey }
    notify()
}

export function markSessionWhimsyShown(impressionKey?: string): void {
    const nextKey = impressionKey ?? null
    if (state.sessionWhimsyShown && state.activeImpressionKey === nextKey) return
    state = { ...state, sessionWhimsyShown: true, activeImpressionKey: nextKey }
    notify()
}

export function clearActiveImpression(): void {
    if (state.activeImpressionKey === null) return
    state = { ...state, activeImpressionKey: null }
    notify()
}

export function resetStuckRuntimeForTests(now = Date.now()): void {
    recentClicks.length = 0
    busySources.clear()
    state = createInitialState(now)
    notify()
}
