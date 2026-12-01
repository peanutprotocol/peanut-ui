'use client'

import { AnimatePresence } from 'framer-motion'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { parseAsString, useQueryStates } from 'nuqs'
import posthog from 'posthog-js'
import * as Sentry from '@sentry/nextjs'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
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
import { decideStuckIntervention } from '../decideIntervention'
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
    parseDemoSurface,
    surfaceForPath,
} from '../routeJourney'
import {
    clearActiveImpression,
    evaluateIdleTick,
    getStuckRuntimeSnapshot,
    markSeenDepositDetailsUnfundedInSession,
    markSessionNudgeShown,
    markSessionWhimsyShown,
    noteElementClick,
    noteUserActivity,
    setStuckDocumentVisible,
    setStuckRoute,
    subscribeStuckRuntime,
} from '../signalStore'
import type { BugReportCategory, StuckSurface } from '../types'
import { useKeyboardOpen } from '../useKeyboardOpen'
import { ActiveIssueDrawer } from './ActiveIssueDrawer'
import { AddMoneyHelpDrawer } from './AddMoneyHelpDrawer'
import { HomeFundedDrawer } from './HomeFundedDrawer'
import { PeanutBuddy } from './PeanutBuddy'

const IDLE_POLL_MS = 5_000
const MIN_UNFUNDED_EXIT_DWELL_MS = 10_000
const CHECKPOINT_SECONDS = [0, 15, 30, 60] as const
const IS_PROD_DOMAIN = BASE_URL === 'https://peanut.me'
const DIRECT_SUPPORT_SURFACES = new Set<StuckSurface>(['verify_loop', 'setup_passkey'])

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

    // Run keyboard guard identically in BOTH control and treatment arms so holdout eligibility is apples-to-apples.
    const isKeyboardOpen = useKeyboardOpen(Boolean(surface || demoSurface))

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

        document.addEventListener('visibilitychange', onVisibility)
        // `scroll` does not bubble, so capture phase is required to catch `#scrollable-content` scrolling.
        document.addEventListener('scroll', onActivity, { capture: true, passive: true })
        window.addEventListener('click', onClick, { passive: true })
        window.addEventListener('keydown', onActivity, { passive: true })
        window.addEventListener('input', onActivity, { passive: true })
        window.addEventListener('touchmove', onActivity, { passive: true })

        return () => {
            document.removeEventListener('visibilitychange', onVisibility)
            document.removeEventListener('scroll', onActivity, { capture: true })
            window.removeEventListener('click', onClick)
            window.removeEventListener('keydown', onActivity)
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

    // Leak-free browser-feature checkpoint logging (entry, 15s, 30s, 60s of active visible dwell)
    // so any future mid-session model trains strictly on real browser-observable features.
    const loggedCheckpointsRef = useRef<Set<string>>(new Set())
    useEffect(() => {
        if (isStuckExcludedPath(effectiveRoute) || !surface || analyticsOptedOut) return
        const dwellSeconds = runtime.activeDwellMs / 1000
        for (const cp of CHECKPOINT_SECONDS) {
            if (dwellSeconds < cp) continue
            const key = `${effectiveRoute}:${cp}`
            if (loggedCheckpointsRef.current.has(key)) continue
            loggedCheckpointsRef.current.add(key)
            posthog.capture(ANALYTICS_EVENTS.STUCK_SIGNAL_CHECKPOINT, {
                checkpoint_s: cp,
                journey,
                surface,
                platform: getPlatform(),
                logged_in: Boolean(userId),
                is_deposit_details_step: runtime.isDepositDetailsStep,
                active_dwell_ms: Math.round(runtime.activeDwellMs),
                active_idle_ms: Math.round(runtime.activeIdleMs),
                has_app_error: runtime.flags.appError,
                has_money_failed: runtime.flags.moneyFailed,
                has_kyc_blocked: runtime.flags.kycBlocked,
                has_rage_taps: runtime.flags.rageTaps,
                local_verify_attempts: runtime.localVerifyAttempts,
                passkey_cancel_count: runtime.passkeyCancelCount,
                corridor_switch_count: runtime.corridorSwitchCount,
                error_retry_count: runtime.errorRetryCount,
            })
        }
    }, [effectiveRoute, surface, journey, analyticsOptedOut, userId, runtime])

    const activeImpressionMatchesCurrentRoute =
        runtime.activeImpressionKey !== null && runtime.activeImpressionKey.startsWith(`${effectiveRoute}:`)
    const activeImpressionIsWhimsy = runtime.activeImpressionKey === `${effectiveRoute}:home_wave`

    const decision = useMemo(
        () =>
            decideStuckIntervention({
                surface,
                uiEnabled,
                isProdDomain: IS_PROD_DOMAIN,
                dismissedThisVisit,
                isDepositDetailsStep: runtime.isDepositDetailsStep,
                activeDwellMs: runtime.activeDwellMs,
                activeDwellSincePasskeyCancelMs: runtime.activeDwellSincePasskeyCancelMs,
                activeIdleMs: runtime.activeIdleMs,
                flags: runtime.flags,
                hadSessionFriction: runtime.hadSessionFriction,
                seenDepositDetailsUnfundedInSession: runtime.seenDepositDetailsUnfundedInSession,
                memory,
                nowMs,
                // Once an impression lands, keep THAT buddy mounted for this visit, while blocking any second buddy on later routes.
                sessionNudgeShown:
                    runtime.sessionNudgeShown && !(activeImpressionMatchesCurrentRoute && !activeImpressionIsWhimsy),
                sessionWhimsyShown: runtime.sessionWhimsyShown && !activeImpressionIsWhimsy,
                hasOverlayOpen: anyOverlayOpen || drawerSurface !== null,
                isKeyboardOpen,
                isFlowBusy: runtime.isFlowBusy,
                passkeyStepState: runtime.passkeyStepState,
                localVerifyAttempts: runtime.localVerifyAttempts,
                passkeyCancelCount: runtime.passkeyCancelCount,
                corridorSwitchCount: runtime.corridorSwitchCount,
                errorRetryCount: runtime.errorRetryCount,
                balanceUsd,
                hasSpent,
                demoSurface,
                whimsyLatched: whimsyLatchedRoute === effectiveRoute,
            }),
        [
            surface,
            uiEnabled,
            dismissedThisVisit,
            runtime,
            memory,
            nowMs,
            activeImpressionMatchesCurrentRoute,
            activeImpressionIsWhimsy,
            anyOverlayOpen,
            drawerSurface,
            isKeyboardOpen,
            balanceUsd,
            hasSpent,
            demoSurface,
            whimsyLatchedRoute,
            effectiveRoute,
        ]
    )

    // Latch `home_wave` once it begins entering on this route so a minor touch/scroll does not unmount
    // Peanut mid-walk or mid-wave; release immediately if any hard safety guard interrupts.
    const hardGuardActive = anyOverlayOpen || drawerSurface !== null || isKeyboardOpen || runtime.isFlowBusy
    useEffect(() => {
        if (hardGuardActive) {
            if (whimsyLatchedRoute !== null) setWhimsyLatchedRoute(null)
            return
        }
        if (decision.show && decision.mode === 'whimsy' && !decision.isDemo && whimsyLatchedRoute !== effectiveRoute) {
            setWhimsyLatchedRoute(effectiveRoute)
        }
    }, [hardGuardActive, decision, whimsyLatchedRoute, effectiveRoute])

    // Holdout comparability: log `stuck_buddy_eligible` identically in BOTH treatment and control arms,
    // applying the same once-per-session virtual cap in control so neither arm double-counts a session.
    const eligibleLoggedRef = useRef<string | null>(null)
    useEffect(() => {
        const eligibleMatch =
            decision.show && decision.eligible
                ? { surface: decision.surface, mode: decision.mode, reason: decision.reason, arm: 'treatment' as const }
                : !decision.show && decision.eligibleInControl
                  ? { ...decision.eligibleInControl, arm: 'control' as const }
                  : null
        if (!eligibleMatch) return
        const key = `${effectiveRoute}:${eligibleMatch.surface}:${eligibleMatch.reason}:${eligibleMatch.arm}`
        if (eligibleLoggedRef.current === key) return
        eligibleLoggedRef.current = key
        if (eligibleMatch.arm === 'control') {
            if (eligibleMatch.mode === 'whimsy') {
                markSessionWhimsyShown()
            } else {
                markSessionNudgeShown()
            }
        }
        posthog.capture(ANALYTICS_EVENTS.STUCK_BUDDY_ELIGIBLE, {
            surface: eligibleMatch.surface,
            mode: eligibleMatch.mode,
            reason: eligibleMatch.reason,
            arm: eligibleMatch.arm,
            journey,
        })
    }, [decision, effectiveRoute, journey])

    const shownLoggedRef = useRef<string | null>(null)
    const whimsyLandedRef = useRef(false)
    const handleImpression = useCallback(() => {
        if (!decision.show) return
        if (!decision.isDemo) {
            if (decision.mode === 'whimsy') {
                whimsyLandedRef.current = true
                markSessionWhimsyShown(`${effectiveRoute}:home_wave`)
            } else {
                markSessionNudgeShown(`${effectiveRoute}:${decision.surface}`)
            }
        }
        const key = `${effectiveRoute}:${decision.surface}:${decision.reason}`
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

    const clearance =
        variant === 'setup'
            ? 'setup-footer'
            : effectiveRoute.startsWith('/add-money') || effectiveRoute.startsWith('/verify')
              ? 'footer'
              : 'bottom-nav'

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
