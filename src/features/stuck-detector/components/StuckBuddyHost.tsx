'use client'

import { AnimatePresence } from 'framer-motion'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { parseAsString, useQueryStates } from 'nuqs'
import posthog from 'posthog-js'
import * as Sentry from '@sentry/nextjs'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { BASE_URL } from '@/constants/general.consts'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useAuth } from '@/context/authContext'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { useAttentionOptional } from '@/features/attention/AttentionProvider'
import { useFeatureFlags } from '@/hooks/useFeatureFlag'
import { useWallet } from '@/hooks/wallet/useWallet'
import type { FirstPaymentRoute } from '@/utils/activation-step.utils'
import { getPlatform } from '@/utils/capacitor'
import { useAnyAppOverlayOpen } from '@/utils/overlay-visibility'
import { redactSupportText } from '@/utils/support-context'
import { buildCheckpointPayload } from '../buildCheckpointPayload'
import { COPY_QUIET_MS, decideStuckIntervention, matchSurfaceRule } from '../decideIntervention'
import {
    HELPER_CLEARANCE_CLASS,
    HELPER_FOOTPRINT_SIZE_CLASS,
    HELPER_POSITION_CLASS,
    type HelperClearance,
    useFootprintCoversActionable,
} from '../helperFootprint'
import {
    readStuckMemory,
    recordSurfaceActionCooldown,
    recordSurfaceDismissal,
    recordSurfaceIgnoredCooldown,
} from '../memory'
import {
    canonicalStuckRoute,
    isArsDepositPath,
    isStuckExcludedPath,
    journeyForPath,
    parseDisabledSurfaces,
    railClassForPath,
    parseDemoSurface,
    surfaceForPath,
} from '../routeJourney'
import {
    clearActiveImpression,
    evaluateIdleTick,
    getStuckRuntimeSnapshot,
    markHelperLanded,
    markSeenDepositDetailsUnfundedInSession,
    markSessionNudgeShown,
    markSessionWhimsyShown,
    noteElementClick,
    noteStuckSelectionCopy,
    noteUserActivity,
    noteUserInteraction,
    setStuckDocumentVisible,
    setStuckRoute,
    stuckStepOf,
    subscribeCheckpointSignals,
    subscribeStuckRuntime,
    type StuckRuntimeSnapshot,
} from '../signalStore'
import type {
    BugReportCategory,
    StuckCheckpointSignal,
    StuckCheckpointTrigger,
    StuckDecisionInput,
    StuckMemory,
    StuckSurface,
} from '../types'
import { useKeyboardOpen } from '../useKeyboardOpen'
import { ActiveIssueDrawer } from './ActiveIssueDrawer'
import { AddMoneyHelpDrawer } from './AddMoneyHelpDrawer'
import { HomeFundedDrawer } from './HomeFundedDrawer'
import { PeanutBuddy } from './PeanutBuddy'
import { twMerge } from '@/utils/tw'

const IDLE_POLL_MS = 5_000
const MIN_UNFUNDED_EXIT_DWELL_MS = 10_000
const CHECKPOINT_SECONDS = [0, 15, 30, 60] as const
const IS_PROD_DOMAIN = BASE_URL === 'https://peanut.me'
const DIRECT_SUPPORT_SURFACES = new Set<StuckSurface>(['verify_loop', 'setup_passkey'])
const RELEASE = process.env.NEXT_PUBLIC_GIT_COMMIT_HASH || 'unknown'

/** Only treatment writes the memory, so any record in it means the helper showed on this device before. */
const memoryHasHistory = (memory: StuckMemory) =>
    memory.lifetimeDismissCount > 0 || memory.globalQuietUntil > 0 || Object.keys(memory.dismissedUntil).length > 0

/** The decision inputs that come straight from the runtime store (shared by the decision and signal rows). */
const runtimeDecisionFields = (runtime: StuckRuntimeSnapshot) => ({
    isDepositDetailsStep: runtime.isDepositDetailsStep,
    activeDwellMs: runtime.activeDwellMs,
    activeDwellSincePasskeyCancelMs: runtime.activeDwellSincePasskeyCancelMs,
    activeIdleMs: runtime.activeIdleMs,
    flags: runtime.flags,
    hadSessionFriction: runtime.hadSessionFriction,
    seenDepositDetailsUnfundedInSession: runtime.seenDepositDetailsUnfundedInSession,
    sessionNudgeShown: runtime.sessionNudgeShown,
    sessionWhimsyShown: runtime.sessionWhimsyShown,
    isFlowBusy: runtime.isFlowBusy,
    passkeyStepState: runtime.passkeyStepState,
    localVerifyAttempts: runtime.localVerifyAttempts,
    passkeyCancelCount: runtime.passkeyCancelCount,
    corridorSwitchCount: runtime.corridorSwitchCount,
    errorRetryCount: runtime.errorRetryCount,
    idCaptureClosedCount: runtime.idCaptureClosedCount,
    activeDwellSinceIdCloseMs: runtime.activeDwellSinceIdCloseMs,
})

const posthogFlagsLoaded = () =>
    Boolean((posthog as unknown as { featureFlags?: { hasLoadedFlags?: boolean } }).featureFlags?.hasLoadedFlags)

interface StuckBuddyCoreProps {
    variant: 'app' | 'setup'
    balanceUsd: number | null
    hasSpent: boolean
    firstPaymentRoute: FirstPaymentRoute | null
    cardHeld: boolean
}

function StuckBuddyCore({ variant, balanceUsd, hasSpent, firstPaymentRoute, cardHeld }: StuckBuddyCoreProps) {
    const pathname = usePathname() || ''
    const [urlParams] = useQueryStates({
        country: parseAsString,
        view: parseAsString,
        stuck_demo: parseAsString,
    })
    const effectiveRoute = useMemo(
        () => canonicalStuckRoute(pathname, urlParams.country, urlParams.view),
        [pathname, urlParams.country, urlParams.view]
    )
    const router = useRouter()
    const t = useTranslations('stuckBuddy')
    const { user } = useAuth()
    const userId = user?.user?.userId ?? null
    const modals = useModalsContextOptional()
    const isFlagEnabled = useFeatureFlags()
    const anyOverlayOpen = useAnyAppOverlayOpen()

    const runtime = useSyncExternalStore(subscribeStuckRuntime, getStuckRuntimeSnapshot, getStuckRuntimeSnapshot)
    const analyticsOptedOut = typeof posthog.has_opted_out_capturing === 'function' && posthog.has_opted_out_capturing()

    // Functional dismissal preferences are always read regardless of analytics consent (never re-nag opted-out users).
    const [memory, setMemory] = useState(() => readStuckMemory(userId))
    const [drawerSurface, setDrawerSurface] = useState<StuckSurface | null>(null)
    const [dismissedThisVisit, setDismissedThisVisit] = useState(false)
    const [whimsyLatchedRoute, setWhimsyLatchedRoute] = useState<string | null>(null)
    const [nowMs, setNowMs] = useState(() => Date.now())

    const demoSurface = useMemo(
        () =>
            parseDemoSurface(
                urlParams.stuck_demo ? `?stuck_demo=${encodeURIComponent(urlParams.stuck_demo)}` : '',
                !IS_PROD_DOMAIN
            ),
        [urlParams.stuck_demo]
    )

    const surface = useMemo(() => surfaceForPath(effectiveRoute, hasSpent), [effectiveRoute, hasSpent])
    const journey = useMemo(() => journeyForPath(effectiveRoute), [effectiveRoute])
    // nonProdBypass: staging/preview/local run the buddy at 100% for QA; production (peanut.me) strictly obeys PostHog (default false).
    const uiEnabled = Boolean(demoSurface) || isFlagEnabled('stuck-buddy-interventions', { nonProdBypass: true })
    const arm = uiEnabled ? 'treatment' : 'control'
    // The per-surface off switch, read again whenever flags load.
    const disabledSurfaces = useMemo(
        () =>
            parseDisabledSurfaces(
                typeof posthog.getFeatureFlagPayload === 'function'
                    ? posthog.getFeatureFlagPayload('stuck-buddy-interventions')
                    : null
            ),
        // `isFlagEnabled` IS the reactivity trigger (useFeatureFlags): a new identity per flag-load event.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [isFlagEnabled]
    )
    // Flags read false until PostHog answers: until then a session is neither arm, so nothing is logged as eligible.
    const [flagsLoaded, setFlagsLoaded] = useState(posthogFlagsLoaded)
    useEffect(() => {
        if (flagsLoaded || typeof posthog.onFeatureFlags !== 'function') return
        return posthog.onFeatureFlags(() => setFlagsLoaded(true))
    }, [flagsLoaded])

    // Run keyboard guard identically in BOTH control and treatment arms so holdout eligibility is apples-to-apples.
    const isKeyboardOpen = useKeyboardOpen(Boolean(surface || demoSurface))
    // A copy from a text selection never goes through copyTextToClipboard, so it is caught here.
    useEffect(() => {
        if (!surface && !demoSurface) return
        const onCopy = () => noteStuckSelectionCopy()
        document.addEventListener('copy', onCopy, true)
        return () => document.removeEventListener('copy', onCopy, true)
    }, [surface, demoSurface])
    const isCopying = runtime.lastCopyAtMs > 0 && nowMs - runtime.lastCopyAtMs < COPY_QUIET_MS

    const clearance: HelperClearance =
        variant === 'setup'
            ? 'setup-footer'
            : effectiveRoute.startsWith('/add-money') || effectiveRoute.startsWith('/verify')
              ? 'footer'
              : 'bottom-nav'
    // The probe stands exactly where the helper would; it is measured in both arms, so eligibility stays comparable.
    const footprintProbeRef = useRef<HTMLDivElement>(null)
    const [footprintMode, setFootprintMode] = useState<'stuck' | 'whimsy'>('stuck')
    const { coversContent, roomPx } = useFootprintCoversActionable(
        footprintProbeRef,
        Boolean(surface || demoSurface),
        `${effectiveRoute}:${runtime.stepKey}:${footprintMode}:${clearance}:${nowMs}`
    )

    useEffect(() => {
        setMemory(readStuckMemory(userId))
    }, [userId])

    useEffect(() => {
        setStuckRoute(effectiveRoute)
        setDismissedThisVisit(false)
        setWhimsyLatchedRoute(null)
    }, [effectiveRoute])

    // Record `seenDepositDetailsUnfundedInSession` in memory (no localStorage write) when leaving a bank-details step
    // after >=10s dwell with verified $0 balance so both control and treatment arms compute identical eligibility.
    const balanceUsdRef = useRef(balanceUsd)
    balanceUsdRef.current = balanceUsd
    // Updated only while the details step is live: leaving for another route unmounts the details and resets the
    // route's dwell to 0 in the same commit, so the cleanup below must read the dwell from the last render on the step.
    const depositDetailsDwellRef = useRef(0)
    if (runtime.isDepositDetailsStep) depositDetailsDwellRef.current = runtime.activeDwellMs
    useEffect(() => {
        if (!runtime.isDepositDetailsStep) return
        return () => {
            if (
                balanceUsdRef.current !== null &&
                balanceUsdRef.current <= 0 &&
                depositDetailsDwellRef.current >= MIN_UNFUNDED_EXIT_DWELL_MS
            ) {
                markSeenDepositDetailsUnfundedInSession()
            }
        }
    }, [runtime.isDepositDetailsStep])

    // Visibility-aware dwell/idle clocks + activity (incl. capture-phase scroll inside `#scrollable-content` and touchmove)
    // + same-element rage-click listener.
    useEffect(() => {
        if (typeof window === 'undefined' || isStuckExcludedPath(effectiveRoute)) return
        setStuckDocumentVisible(document.visibilityState === 'visible')

        const onVisibility = () => setStuckDocumentVisible(document.visibilityState === 'visible')
        const onClick = (event: MouseEvent) => {
            const target = event.target as HTMLElement | null
            const ignored = Boolean(target?.closest?.('[data-stuck-ignore="true"]'))
            noteElementClick(event.target, event.clientX, event.clientY, ignored)
        }
        const onActivity = () => noteUserActivity()
        // the helper's own controls exist only in treatment: a key press on them is activity, not an interaction
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null
            if (target?.closest?.('[data-stuck-ignore="true"]')) noteUserActivity()
            else noteUserInteraction()
        }

        document.addEventListener('visibilitychange', onVisibility)
        // `scroll` does not bubble, so capture phase is required to catch `#scrollable-content` scrolling.
        document.addEventListener('scroll', onActivity, { capture: true, passive: true })
        window.addEventListener('click', onClick, { passive: true })
        window.addEventListener('keydown', onKey, { passive: true })
        window.addEventListener('input', onActivity, { passive: true })
        window.addEventListener('touchmove', onActivity, { passive: true })

        return () => {
            document.removeEventListener('visibilitychange', onVisibility)
            document.removeEventListener('scroll', onActivity, { capture: true })
            window.removeEventListener('click', onClick)
            window.removeEventListener('keydown', onKey)
            window.removeEventListener('input', onActivity)
            window.removeEventListener('touchmove', onActivity)
        }
    }, [effectiveRoute])

    // Periodic visible dwell & idle tick (5s cadence; skipped on excluded routes).
    useEffect(() => {
        if (isStuckExcludedPath(effectiveRoute) || (!surface && !demoSurface)) return
        const interval = window.setInterval(() => {
            const now = Date.now()
            evaluateIdleTick(now)
            setNowMs(now)
        }, IDLE_POLL_MS)
        return () => window.clearInterval(interval)
    }, [effectiveRoute, surface, demoSurface])

    const activeImpressionMatchesCurrentRoute =
        runtime.activeImpressionKey !== null && runtime.activeImpressionKey.startsWith(`${effectiveRoute}:`)
    const activeImpressionIsWhimsy = runtime.activeImpressionKey === `${effectiveRoute}:home_wave`

    // The state as both arms see it. The real decision below adds what only treatment has; the checkpoint
    // reads this one, so its rule fields are the same in both arms.
    const policyInput = useMemo(
        (): StuckDecisionInput => ({
            surface,
            uiEnabled,
            isProdDomain: IS_PROD_DOMAIN,
            dismissedThisVisit: false,
            ...runtimeDecisionFields(runtime),
            memory,
            nowMs,
            hasOverlayOpen: anyOverlayOpen,
            isKeyboardOpen,
            isCopying,
            coversContent,
            balanceUsd,
            hasSpent,
            demoSurface,
            whimsyLatched: false,
        }),
        [
            surface,
            uiEnabled,
            runtime,
            memory,
            nowMs,
            anyOverlayOpen,
            isKeyboardOpen,
            isCopying,
            coversContent,
            balanceUsd,
            hasSpent,
            demoSurface,
        ]
    )

    // The waving mascot alone is smaller than a prompt with its bubble: measure the one that would show.
    const nextFootprintMode = demoSurface
        ? demoSurface === 'home_wave'
            ? 'whimsy'
            : 'stuck'
        : (matchSurfaceRule(policyInput)?.mode ?? 'stuck')
    useEffect(() => setFootprintMode(nextFootprintMode), [nextFootprintMode])

    const decision = useMemo(
        () =>
            decideStuckIntervention({
                ...policyInput,
                dismissedThisVisit,
                // Once an impression lands, keep THAT buddy mounted for this visit, while blocking any second buddy on later routes.
                sessionNudgeShown:
                    runtime.sessionNudgeShown && !(activeImpressionMatchesCurrentRoute && !activeImpressionIsWhimsy),
                sessionWhimsyShown: runtime.sessionWhimsyShown && !activeImpressionIsWhimsy,
                hasOverlayOpen: anyOverlayOpen || drawerSurface !== null,
                whimsyLatched: whimsyLatchedRoute === effectiveRoute,
                disabledSurfaces,
            }),
        [
            policyInput,
            dismissedThisVisit,
            runtime.sessionNudgeShown,
            runtime.sessionWhimsyShown,
            activeImpressionMatchesCurrentRoute,
            activeImpressionIsWhimsy,
            anyOverlayOpen,
            drawerSurface,
            whimsyLatchedRoute,
            effectiveRoute,
            disabledSurfaces,
        ]
    )

    // Browser-only checkpoint rows, the training set for a future model. One builder writes every row
    // (mono engineering/analytics/activation/2026-11-28-realtime-stuck-detection/model-design-2026-12.md).
    const checkpointContext = {
        surface,
        journey,
        arm,
        flagsLoaded,
        helperShownBefore: runtime.helperShownInSession || memoryHasHistory(memory),
        loggedIn: Boolean(userId),
        runtime,
        balanceUsd,
        hasSpent,
        policyInput,
        skip: isStuckExcludedPath(effectiveRoute) || analyticsOptedOut,
    } as const
    const checkpointContextRef = useRef(checkpointContext)
    checkpointContextRef.current = checkpointContext
    const emitCheckpoint = useCallback(
        (
            trigger: StuckCheckpointTrigger,
            checkpointS: number | null,
            triggerSignal: StuckCheckpointSignal | null,
            // a signal row carries the state right after its signal, not the last render's
            at?: StuckRuntimeSnapshot
        ) => {
            const rendered = checkpointContextRef.current
            const ctx = at
                ? {
                      ...rendered,
                      runtime: at,
                      helperShownBefore: at.helperShownInSession || rendered.helperShownBefore,
                      policyInput: { ...rendered.policyInput, ...runtimeDecisionFields(at) },
                  }
                : rendered
            if (ctx.skip || !ctx.surface) return
            posthog.capture(
                ANALYTICS_EVENTS.STUCK_SIGNAL_CHECKPOINT,
                buildCheckpointPayload({
                    trigger,
                    checkpointS,
                    triggerSignal,
                    arm: ctx.arm,
                    flagsLoaded: ctx.flagsLoaded,
                    helperShownBefore: ctx.helperShownBefore,
                    journey: ctx.journey,
                    surface: ctx.surface,
                    step: stuckStepOf(ctx.runtime),
                    // the held-account details live on /add-money with query params; they are always a bank rail
                    railClass: ctx.runtime.accountDetailsActive ? 'bank' : railClassForPath(ctx.runtime.pathname),
                    platform: getPlatform(),
                    loggedIn: ctx.loggedIn,
                    release: RELEASE,
                    runtime: ctx.runtime,
                    balanceUsd: ctx.balanceUsd,
                    hasSpent: ctx.hasSpent,
                    decisionInput: ctx.policyInput,
                })
            )
        },
        []
    )

    // Time rows at 0, 15, 30 and 60 s of visible dwell, once per step visit: the amount step and the bank
    // details on one route are two steps, and a second visit to a step gets its own rows.
    const loggedCheckpointsRef = useRef<Set<string>>(new Set())
    useEffect(() => {
        if (!surface || !runtime.stepKey) return
        const dwellSeconds = runtime.activeDwellMs / 1000
        for (const cp of CHECKPOINT_SECONDS) {
            if (dwellSeconds < cp) continue
            const key = `${runtime.stepKey}#${runtime.visitOrdinal}:${cp}`
            if (loggedCheckpointsRef.current.has(key)) continue
            loggedCheckpointsRef.current.add(key)
            emitCheckpoint('time', cp, null)
        }
    }, [surface, runtime.stepKey, runtime.visitOrdinal, runtime.activeDwellMs, emitCheckpoint])

    // Signal rows: three of the six rules fire on an event, so a row holds the state at that moment.
    useEffect(
        () => subscribeCheckpointSignals((signal, snapshot) => emitCheckpoint('signal', null, signal, snapshot)),
        [emitCheckpoint]
    )

    // Latch `home_wave` once it begins entering on this route so a minor touch/scroll does not unmount
    // Peanut mid-walk or mid-wave; release immediately if any hard safety guard interrupts.
    const hardGuardActive =
        anyOverlayOpen || drawerSurface !== null || isKeyboardOpen || isCopying || coversContent || runtime.isFlowBusy
    useEffect(() => {
        if (hardGuardActive) {
            if (whimsyLatchedRoute !== null) setWhimsyLatchedRoute(null)
            return
        }
        if (decision.show && decision.mode === 'whimsy' && !decision.isDemo && whimsyLatchedRoute !== effectiveRoute) {
            setWhimsyLatchedRoute(effectiveRoute)
        }
    }, [hardGuardActive, decision, whimsyLatchedRoute, effectiveRoute])

    // Holdout comparability: both arms log `stuck_buddy_eligible` and spend the session cap at the same moment,
    // the rule match, never later when the mascot lands. Nothing is logged before the flags load (P7).
    const eligibleLoggedRef = useRef<string | null>(null)
    useEffect(() => {
        if (!flagsLoaded) return
        const eligibleMatch =
            decision.show && decision.eligible
                ? { surface: decision.surface, mode: decision.mode, reason: decision.reason, arm }
                : !decision.show && decision.eligibleInControl
                  ? { ...decision.eligibleInControl, arm }
                  : null
        const surfaceOff = !decision.show && decision.suppressedBy === 'surface_off'
        if (!eligibleMatch) return
        // In treatment the key keeps this buddy mounted while it walks in; control has nothing on screen.
        const impressionKey = decision.show
            ? `${effectiveRoute}:${eligibleMatch.mode === 'whimsy' ? 'home_wave' : eligibleMatch.surface}`
            : undefined
        // A reason upgrade while this impression is already mounted (e.g. active_money_failed -> repeat_error_retry
        // 8 ms later) belongs to the same impression and must not double-log eligibility or an extra checkpoint.
        if (decision.show && runtime.activeImpressionKey === impressionKey) return
        const key = `${effectiveRoute}:${eligibleMatch.surface}:${eligibleMatch.arm}`
        if (eligibleLoggedRef.current === key) return
        eligibleLoggedRef.current = key
        // The row describes the state at the match, before the cap below is spent.
        emitCheckpoint('eligible', null, null)
        if (eligibleMatch.mode === 'whimsy') {
            markSessionWhimsyShown(impressionKey)
        } else {
            markSessionNudgeShown(impressionKey)
        }
        posthog.capture(ANALYTICS_EVENTS.STUCK_BUDDY_ELIGIBLE, {
            surface: eligibleMatch.surface,
            mode: eligibleMatch.mode,
            reason: eligibleMatch.reason,
            arm: eligibleMatch.arm,
            surface_off: surfaceOff,
            journey,
        })
    }, [decision, effectiveRoute, journey, flagsLoaded, emitCheckpoint, arm, runtime.activeImpressionKey])

    const shownLoggedRef = useRef<string | null>(null)
    const whimsyLandedRef = useRef(false)
    const handleImpression = useCallback(() => {
        if (!decision.show) return
        if (!decision.isDemo) {
            markHelperLanded()
            if (decision.mode === 'whimsy') {
                whimsyLandedRef.current = true
                markSessionWhimsyShown(`${effectiveRoute}:home_wave`)
            } else {
                markSessionNudgeShown(`${effectiveRoute}:${decision.surface}`)
            }
        }
        const key = `${effectiveRoute}:${decision.surface}`
        if (shownLoggedRef.current === key) return
        shownLoggedRef.current = key
        posthog.capture(ANALYTICS_EVENTS.STUCK_BUDDY_SHOWN, {
            surface: decision.surface,
            pose: decision.pose,
            mode: decision.mode,
            reason: decision.reason,
            is_demo: decision.isDemo,
        })
    }, [decision, effectiveRoute])

    const handleContactSupport = useCallback(
        (topic: string) => {
            posthog.capture(ANALYTICS_EVENTS.STUCK_BUDDY_ACTION, {
                surface: decision.show ? decision.surface : (drawerSurface ?? 'unknown'),
                action: 'contact_support',
            })
            if (modals) {
                modals.openSupportWithMessage(topic)
            }
        },
        [decision, drawerSurface, modals]
    )

    const handleBuddyAction = useCallback(() => {
        if (!decision.show) return
        setDismissedThisVisit(true)
        setWhimsyLatchedRoute(null)
        if (!decision.isDemo) {
            if (decision.mode === 'whimsy') {
                markSessionWhimsyShown()
            } else {
                markSessionNudgeShown()
            }
            clearActiveImpression()
            setMemory(recordSurfaceActionCooldown(userId, decision.surface))
        }
        posthog.capture(ANALYTICS_EVENTS.STUCK_BUDDY_ACTION, {
            surface: decision.surface,
            action: 'open_helper',
            reason: decision.reason,
        })
        if (DIRECT_SUPPORT_SURFACES.has(decision.surface)) {
            const topic =
                decision.surface === 'verify_loop' ? t('supportTopics.verifyLoop') : t('supportTopics.setupPasskey')
            handleContactSupport(topic)
            return
        }
        if (decision.surface === 'home_wave') {
            // A tap on a waving mascot is curiosity, not a failure report: plain support chat, no topic.
            if (balanceUsd !== null && balanceUsd >= 10 && !hasSpent) setDrawerSurface('home_funded')
            else handleContactSupport('')
            return
        }
        setDrawerSurface(decision.surface)
    }, [decision, userId, handleContactSupport, t, balanceUsd, hasSpent])

    const handleAutoLeave = useCallback(() => {
        setDismissedThisVisit(true)
        setWhimsyLatchedRoute(null)
        clearActiveImpression()
        // Only mark the whimsy cameo cooled down if it actually landed (never penalize a failed Lottie load),
        // and never spend the session's real stuck-help nudge cap.
        if (decision.show && !decision.isDemo && decision.mode === 'whimsy' && whimsyLandedRef.current) {
            whimsyLandedRef.current = false
            markSessionWhimsyShown()
            setMemory(recordSurfaceActionCooldown(userId, 'home_wave'))
        }
    }, [decision, userId])

    const handleDismiss = useCallback(() => {
        if (!decision.show) return
        setDismissedThisVisit(true)
        setWhimsyLatchedRoute(null)
        if (!decision.isDemo) {
            markSessionNudgeShown()
            clearActiveImpression()
            setMemory(recordSurfaceDismissal(userId, decision.surface))
        }
        posthog.capture(ANALYTICS_EVENTS.STUCK_BUDDY_DISMISSED, {
            surface: decision.surface,
            reason: decision.reason,
        })
    }, [decision, userId])

    const handleIgnored = useCallback(() => {
        if (!decision.show || decision.mode !== 'stuck') return
        setDismissedThisVisit(true)
        if (!decision.isDemo) {
            clearActiveImpression()
            setMemory(recordSurfaceIgnoredCooldown(userId, decision.surface))
        }
        posthog.capture(ANALYTICS_EVENTS.STUCK_BUDDY_IGNORED, {
            surface: decision.surface,
            reason: decision.reason,
        })
    }, [decision, userId])

    const handleSubmitBugReport = useCallback(
        (category: BugReportCategory, categoryLabel: string, rawNote: string) => {
            const safeNote = rawNote ? redactSupportText(rawNote) : ''
            const replayUrl =
                !analyticsOptedOut && typeof posthog.get_session_replay_url === 'function'
                    ? posthog.get_session_replay_url()
                    : undefined
            posthog.capture(ANALYTICS_EVENTS.STUCK_BUG_REPORT_SUBMITTED, {
                category,
                has_note: Boolean(safeNote),
                route: effectiveRoute,
                error_code: runtime.lastErrorCode,
                replay_url: replayUrl ?? null,
            })
            // Never send free-text user notes to Sentry (may contain Pix keys, CPFs, IBANs, or phone numbers);
            // the redacted note reaches support through the prefilled in-app SupportDrawer message below.
            Sentry.captureMessage(`stuck-buddy bug report: ${category}`, {
                level: 'info',
                tags: {
                    feature: 'stuck-detector',
                    category,
                    route: effectiveRoute,
                },
                extra: analyticsOptedOut
                    ? {
                          has_note: Boolean(safeNote),
                          note_length: safeNote.length,
                          lastErrorCode: runtime.lastErrorCode,
                      }
                    : {
                          has_note: Boolean(safeNote),
                          note_length: safeNote.length,
                          lastErrorCode: runtime.lastErrorCode,
                          replayUrl,
                      },
            })
            // The report goes to the support chat as the user's message (web), so it reaches support even if
            // they close the chat. Native Crisp cannot send: there the agent sees it in the support_topic row.
            const prefilled = safeNote
                ? t('supportTopics.bugReportWithNote', {
                      category: categoryLabel,
                      route: effectiveRoute,
                      note: safeNote,
                  })
                : t('supportTopics.bugReport', {
                      category: categoryLabel,
                      route: effectiveRoute,
                  })
            if (modals) {
                modals.sendSupportReport(prefilled)
            }
        },
        [analyticsOptedOut, effectiveRoute, runtime.lastErrorCode, modals, t]
    )

    // When the helper would show but every spot it can stand on holds a control, the page gets room at its end:
    // scrolled there, the helper stands on empty space. Rendered in both arms, so the layouts match.
    const reserveRoom = decision.show || decision.suppressedBy === 'covers_content'
    const scrollContainer = typeof document !== 'undefined' ? document.getElementById('scrollable-content') : null

    const buddyCopy = (() => {
        if (!decision.show) return null
        switch (decision.surface) {
            case 'add_money':
                return { prompt: t('prompts.addMoney'), cta: t('ctas.addMoney') }
            case 'verify_loop':
                return { prompt: t('prompts.verifyLoop'), cta: t('ctas.contactSupport') }
            case 'setup_passkey':
                return { prompt: t('prompts.setupPasskey'), cta: t('ctas.contactSupport') }
            case 'home_funded':
                return { prompt: t('prompts.homeFunded'), cta: t('ctas.homeFunded') }
            case 'home_wave':
                return { prompt: '', cta: '' }
            case 'active_issue':
                return { prompt: t('prompts.activeIssue'), cta: t('ctas.activeIssue') }
        }
    })()

    return (
        <>
            {(surface || demoSurface) && (
                <div
                    ref={footprintProbeRef}
                    aria-hidden
                    data-stuck-ignore="true"
                    data-testid="peanut-buddy-footprint"
                    className={twMerge(
                        'pointer-events-none invisible',
                        HELPER_POSITION_CLASS,
                        HELPER_CLEARANCE_CLASS[clearance],
                        HELPER_FOOTPRINT_SIZE_CLASS[footprintMode]
                    )}
                />
            )}
            {reserveRoom &&
                scrollContainer &&
                createPortal(
                    <div
                        aria-hidden
                        data-stuck-ignore="true"
                        data-testid="peanut-buddy-room"
                        className="shrink-0"
                        style={{ height: roomPx }}
                    />,
                    scrollContainer
                )}
            <AnimatePresence>
                {decision.show && buddyCopy && (
                    <PeanutBuddy
                        key={`${decision.surface}-${decision.pose}`}
                        pose={decision.pose}
                        prompt={buddyCopy.prompt}
                        ctaLabel={buddyCopy.cta}
                        dismissLabel={t('a11y.dismiss')}
                        mascotLabel={t('a11y.openHelper')}
                        clearance={clearance}
                        whimsy={decision.mode === 'whimsy'}
                        onImpression={handleImpression}
                        onAction={handleBuddyAction}
                        onDismiss={handleDismiss}
                        onAutoLeave={handleAutoLeave}
                        onIgnored={handleIgnored}
                    />
                )}
            </AnimatePresence>

            <AddMoneyHelpDrawer
                open={drawerSurface === 'add_money'}
                isArsCorridor={isArsDepositPath(effectiveRoute)}
                onClose={() => setDrawerSurface(null)}
                onContactSupport={handleContactSupport}
            />
            <HomeFundedDrawer
                open={drawerSurface === 'home_funded'}
                firstPaymentRoute={firstPaymentRoute}
                cardHeld={cardHeld}
                onClose={() => setDrawerSurface(null)}
                onOpenQrScanner={() => modals?.setIsQRScannerOpen(true)}
                onNavigate={(href) => router.push(href)}
                onContactSupport={handleContactSupport}
            />
            <ActiveIssueDrawer
                open={drawerSurface === 'active_issue'}
                onClose={() => setDrawerSurface(null)}
                onSubmitBugReport={handleSubmitBugReport}
            />
        </>
    )
}

/** Mounted inside `(mobile-ui)/MobileLayoutClient.tsx` for authenticated in-app flows. */
export function StuckBuddyHost() {
    const { user } = useAuth()
    const { balance } = useWallet()
    // The journey state carries the server's onboarding answer once it loads (the Home checklist's source).
    const onboarding = useAttentionOptional()?.state.onboarding ?? null
    const balanceUsd = balance !== undefined ? Number(balance) / 10 ** PEANUT_WALLET_TOKEN_DECIMALS : null
    const hasSpent = Boolean(user?.user?.isActivated)

    return (
        <StuckBuddyCore
            variant="app"
            balanceUsd={balanceUsd}
            hasSpent={hasSpent}
            firstPaymentRoute={onboarding?.firstPaymentRoute ?? null}
            cardHeld={Boolean(onboarding?.cardHeld)}
        />
    )
}

/** Mounted inside `(setup)/layout.tsx` for unauthenticated setup flows (no wallet queries). */
export function SetupStuckBuddyHost() {
    return (
        <StuckBuddyCore variant="setup" balanceUsd={null} hasSpent={false} firstPaymentRoute={null} cardHeld={false} />
    )
}
