'use client'

import { motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { twMerge } from '@/utils/tw'
import { HELPER_CLEARANCE_CLASS, HELPER_POSITION_CLASS, type HelperClearance } from '../helperFootprint'
import type { StuckBuddyPose } from '../types'
import { PeanutBuddyMascot } from './PeanutBuddyMascot'

export const WHIMSY_WAVE_MS = 9_000
export const WHIMSY_EXIT_SLIDE_MS = 680
export const LOAD_FALLBACK_MS = 1_500
/** A stuck prompt nobody answers leaves on its own, so it never sits over the screen for the rest of the visit. */
export const IGNORED_AUTO_HIDE_MS = 30_000

interface PeanutBuddyProps {
    pose: StuckBuddyPose
    prompt: string
    ctaLabel: string
    dismissLabel: string
    mascotLabel: string
    /** Offset bottom clearance so Peanut always docks cleanly above BottomNav or a pinned CTA footer. */
    clearance: HelperClearance
    /**
     * Playful Home-idle cameo mode (no speech bubble): Peanut walks in, does a friendly Disney
     * hop-wave for ~9s, and walks cheerfully back off the right edge unless tapped.
     */
    whimsy?: boolean
    /** Fired once when the helper actually lands and becomes interactive (for impression capping & telemetry). */
    onImpression?: () => void
    onAction: () => void
    onDismiss: () => void
    onAutoLeave?: () => void
    /** Fired when a stuck prompt has been on screen for `IGNORED_AUTO_HIDE_MS` with no tap. */
    onIgnored?: () => void
}

/**
 * Floating walking Peanut helper ("Clippy-style" entry from the right edge).
 *
 * - Walks in to a pose-matched contact frame, performs a 4-beat Disney hop-turn into
 *   `waving-hello`, `thinking`, or `worried`, and settles cleanly above nav/footers.
 * - Keeps bubble `pointer-events-none` until landed so loading never creates an invisible tap target.
 * - Sits at `z-10` so `Global/Modal` (`z-20`), `Drawer`, and `QRScanner` (`z-50`) always sit above it.
 */
export function PeanutBuddy({
    pose,
    prompt,
    ctaLabel,
    dismissLabel,
    mascotLabel,
    clearance,
    whimsy = false,
    onImpression,
    onAction,
    onDismiss,
    onAutoLeave,
    onIgnored,
}: PeanutBuddyProps) {
    const reducedMotion = Boolean(useReducedMotion())
    // Leaving (a guard fired, a control slid under it): no tap may land on the helper during its exit animation.
    const isPresent = useIsPresent()
    const [bubbleVisible, setBubbleVisible] = useState(reducedMotion && !whimsy)
    const [whimsyLanded, setWhimsyLanded] = useState(false)
    const [whimsyExiting, setWhimsyExiting] = useState(false)
    const [mascotLoaded, setMascotLoaded] = useState(false)
    const [mascotFailed, setMascotFailed] = useState(false)
    const [settled, setSettled] = useState(false)
    const impressionReportedRef = useRef(false)
    const settledRef = useRef(false)

    // Each mounted buddy emits at most one terminal outcome (action, dismiss, ignored, or auto-leave),
    // preventing fast double-taps or exit-frame touches on iOS from firing both dismiss and action.
    const settleOnce = useCallback((handler?: () => void) => {
        if (settledRef.current) return
        settledRef.current = true
        setSettled(true)
        handler?.()
    }, [])

    const handleActionClick = useCallback(() => settleOnce(onAction), [settleOnce, onAction])
    const handleDismissClick = useCallback(() => settleOnce(onDismiss), [settleOnce, onDismiss])
    const handleAutoLeaveOnce = useCallback(() => settleOnce(onAutoLeave), [settleOnce, onAutoLeave])

    const reportImpressionOnce = useCallback(() => {
        if (impressionReportedRef.current) return
        impressionReportedRef.current = true
        onImpression?.()
    }, [onImpression])

    const handleLoaded = useCallback(() => {
        setMascotLoaded(true)
    }, [])

    const handleLanded = useCallback(() => {
        if (whimsy) {
            setWhimsyLanded(true)
        } else {
            setBubbleVisible(true)
        }
        reportImpressionOnce()
    }, [whimsy, reportImpressionOnce])

    const handleLoadFailed = useCallback(() => {
        setMascotFailed(true)
        if (whimsy) {
            handleAutoLeaveOnce()
            return
        }
        setBubbleVisible(true)
        reportImpressionOnce()
    }, [whimsy, handleAutoLeaveOnce, reportImpressionOnce])

    // Reduced-motion stuck bubble is visible immediately on mount: report impression once.
    useEffect(() => {
        if (reducedMotion && !whimsy) {
            reportImpressionOnce()
        }
    }, [reducedMotion, whimsy, reportImpressionOnce])

    // If the Lottie chunk stalls before assets finish loading, reveal the stuck bubble after 1.5s (or bail on whimsy).
    // Cleared as soon as mascot assets load (`mascotLoaded`) so walk-in + pose transition time never triggers a false bail.
    useEffect(() => {
        if (mascotLoaded || mascotFailed || bubbleVisible || whimsyLanded || reducedMotion) return
        const timer = window.setTimeout(() => {
            if (whimsy) {
                handleAutoLeaveOnce()
            } else {
                setBubbleVisible(true)
                reportImpressionOnce()
            }
        }, LOAD_FALLBACK_MS)
        return () => window.clearTimeout(timer)
    }, [
        mascotLoaded,
        mascotFailed,
        bubbleVisible,
        whimsyLanded,
        reducedMotion,
        whimsy,
        handleAutoLeaveOnce,
        reportImpressionOnce,
    ])

    // In playful whimsy mode, auto-turn and walk cheerfully back off-screen after waving.
    useEffect(() => {
        if (!whimsy || !whimsyLanded) return
        const startExitTimer = window.setTimeout(() => {
            setWhimsyExiting(true)
        }, WHIMSY_WAVE_MS)
        return () => window.clearTimeout(startExitTimer)
    }, [whimsy, whimsyLanded])

    useEffect(() => {
        if (!whimsy || !whimsyExiting) return
        const finishTimer = window.setTimeout(() => {
            handleAutoLeaveOnce()
        }, WHIMSY_EXIT_SLIDE_MS)
        return () => window.clearTimeout(finishTimer)
    }, [whimsy, whimsyExiting, handleAutoLeaveOnce])

    // The host re-creates its callbacks on every 5 s clock tick; a ref keeps that from restarting the timer.
    const onIgnoredRef = useRef(onIgnored)
    onIgnoredRef.current = onIgnored
    const isPromptOnScreen = !whimsy && (bubbleVisible || reducedMotion)
    // Visible time only, like the helper's other clocks: time in the bank app is not time spent ignoring it.
    useEffect(() => {
        if (!isPromptOnScreen) return
        let remaining = IGNORED_AUTO_HIDE_MS
        let startedAt = 0
        let timer: number | undefined
        const start = () => {
            startedAt = Date.now()
            timer = window.setTimeout(() => settleOnce(() => onIgnoredRef.current?.()), remaining)
        }
        const pause = () => {
            if (timer === undefined) return
            window.clearTimeout(timer)
            timer = undefined
            remaining = Math.max(0, remaining - (Date.now() - startedAt))
        }
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') pause()
            else if (timer === undefined) start()
        }
        if (document.visibilityState !== 'hidden') start()
        document.addEventListener('visibilitychange', onVisibility)
        return () => {
            document.removeEventListener('visibilitychange', onVisibility)
            if (timer !== undefined) window.clearTimeout(timer)
        }
    }, [isPromptOnScreen, settleOnce])

    // Skip unrequested whimsical motion completely under prefers-reduced-motion or mascot load failure.
    if (whimsy && (reducedMotion || mascotFailed)) return null

    const isBubbleInteractive = !settled && (bubbleVisible || reducedMotion)
    const isMascotInteractive = !settled && (whimsy ? whimsyLanded : isBubbleInteractive)

    return (
        <motion.aside
            data-stuck-ignore="true"
            data-testid={whimsy ? 'peanut-buddy-whimsy' : 'peanut-buddy'}
            initial={reducedMotion ? { opacity: 0 } : { x: 148, opacity: 0 }}
            animate={whimsyExiting ? { x: 148, opacity: 0 } : reducedMotion ? { opacity: 1 } : { x: 0, opacity: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { x: 148, opacity: 0 }}
            transition={
                reducedMotion
                    ? { duration: 0.2 }
                    : whimsyExiting
                      ? {
                            x: { duration: WHIMSY_EXIT_SLIDE_MS / 1000, ease: [0.4, 0, 1, 1] },
                            opacity: { duration: 0.25, delay: 0.4 },
                        }
                      : {
                            x: { duration: 0.72, ease: [0.22, 1, 0.36, 1] },
                            opacity: { duration: 0.18 },
                        }
            }
            className={twMerge(
                'pointer-events-none z-10 flex max-w-[calc(100vw-1.5rem)] items-end gap-2',
                HELPER_POSITION_CLASS,
                HELPER_CLEARANCE_CLASS[clearance],
                !isPresent && '[&_*]:pointer-events-none!',
                settled && '[&_*]:pointer-events-none!'
            )}
        >
            {!whimsy && (
                <motion.div
                    initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.9, y: 6 }}
                    animate={isBubbleInteractive ? { opacity: 1, scale: 1, y: 0 } : { opacity: 0, scale: 0.9, y: 6 }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    aria-hidden={!isBubbleInteractive}
                    className={isBubbleInteractive ? 'pointer-events-auto' : 'pointer-events-none'}
                >
                    <Card shadowSize="4" className="max-w-[244px] min-w-[216px] gap-2 p-3">
                        <div className="flex items-start justify-between gap-2">
                            <p
                                aria-live="polite"
                                className="min-w-0 flex-1 pt-1 text-body-s-semibold text-foreground-primary"
                            >
                                {isBubbleInteractive ? prompt : ''}
                            </p>
                            <Button
                                type="button"
                                variant="ghost"
                                shape="square"
                                size="small"
                                icon="cancel"
                                iconSize={20}
                                onClick={handleDismissClick}
                                aria-label={dismissLabel}
                                data-testid="peanut-buddy-dismiss"
                                className="-mt-1 -mr-1 size-11 shrink-0 text-foreground-secondary"
                            />
                        </div>
                        <Button
                            type="button"
                            variant="primary"
                            shadowSize="2"
                            onClick={handleActionClick}
                            data-testid="peanut-buddy-cta"
                        >
                            {ctaLabel}
                        </Button>
                    </Card>
                </motion.div>
            )}

            {!mascotFailed && (
                <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.92, y: -6 }}
                    onClick={handleActionClick}
                    tabIndex={whimsy && whimsyLanded ? 0 : -1}
                    aria-label={mascotLabel}
                    data-testid="peanut-buddy-mascot-btn"
                    className={twMerge(
                        'relative h-24 w-20 shrink-0 cursor-pointer focus-visible:outline-3 focus-visible:outline-action-focus',
                        isMascotInteractive ? 'pointer-events-auto' : 'pointer-events-none'
                    )}
                >
                    <PeanutBuddyMascot
                        targetPose={pose}
                        exiting={whimsyExiting}
                        onLoaded={handleLoaded}
                        onLanded={handleLanded}
                        onLoadFailed={handleLoadFailed}
                    />
                </motion.button>
            )}
        </motion.aside>
    )
}
