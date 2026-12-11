'use client'

import { useEffect, useRef } from 'react'
import { useSubmissionWindow, isInSubmissionWindow } from '@/hooks/useSubmissionWindow'
import { getLockState } from '@/utils/app-lock-state'
import type { IUserProfile } from '@/interfaces/interfaces'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'

/**
 * Singleton auto-refresh poller for the `[USER]` query. Mount EXACTLY ONCE
 * from {@link AuthProvider} — never from a per-component hook like
 * {@link useCapabilities}, since `useCapabilities` is consumed by N components
 * and would spawn N parallel intervals (with React-Query coalescing limiting
 * the actual HTTP fanout to 1, but the interval timers, listeners, and in-flight
 * guard are still per-instance — a CodeRabbit MAJOR finding on the original
 * landing of `useSubmissionWindow`).
 *
 * Polls every {@link USER_AUTO_REFRESH_INTERVAL_MS} for the first
 * {@link USER_AUTO_REFRESH_FAST_WINDOW_MS} of a continuous polling episode, then every
 * {@link USER_AUTO_REFRESH_SLOW_INTERVAL_MS}, and refetches immediately on
 * tab visibility / window focus while either:
 *   - any rail, route, or feature is still provisioning ({@link hasPreparingCapability}), OR
 *   - a post-submission window is active (recent Sumsub/ToS/etc. write —
 *     see {@link useSubmissionWindow}).
 *
 * Self-terminates the moment both predicates are false. The interval callback
 * re-reads the latest predicate from a ref + the module-level submission flag,
 * so the effect itself doesn't re-create when those change.
 */

export const USER_AUTO_REFRESH_INTERVAL_MS = 2_500
// some setting_up states last days (e.g. address required), so fast polling is capped
export const USER_AUTO_REFRESH_FAST_WINDOW_MS = 5 * 60_000
export const USER_AUTO_REFRESH_SLOW_INTERVAL_MS = 4_000

function hasSettingUpFeature(report: FeatureReport | undefined): boolean {
    if (!report) return false
    const entries: (FeatureReportEntry | undefined)[] = [
        report.qr,
        report.card,
        report.bank,
        report.local,
        ...Object.values(report.bank?.accounts ?? {}),
        ...Object.values(report.local?.accounts ?? {}),
    ]
    // Manual reviews (`inReview: true`) can take hours or days; only poll fast for automated provisioning.
    return entries.some((entry) => entry?.state === 'setting_up' && !entry.inReview)
}

function hasAwaitingProviderUpdateFeature(report: FeatureReport | undefined): boolean {
    if (!report) return false
    const entries: (FeatureReportEntry | undefined)[] = [
        report.qr,
        report.card,
        report.bank,
        report.local,
        ...Object.values(report.bank?.accounts ?? {}),
        ...Object.values(report.local?.accounts ?? {}),
    ]
    return entries.some(
        (entry) =>
            entry?.state === 'setting_up' ||
            (entry?.state === 'action_required' && entry.action !== 'verify' && entry.action !== 'activate')
    )
}

/**
 * Whether any feature or rail is awaiting a provider manual review or external action
 * (e.g. Bridge PoA review or Persona selfie). Doesn't poll on an interval, but triggers
 * an immediate `/users/me` catch-up when returning to the foreground within the 5m query staleTime.
 */
export function hasAwaitingProviderUpdate(user: IUserProfile | null | undefined): boolean {
    const capabilities = user?.capabilities
    if (!capabilities) return false
    if (capabilities.rails?.some((rail) => rail.status === 'pending' || rail.status === 'requires-info')) return true
    return hasAwaitingProviderUpdateFeature(capabilities.features)
}

/**
 * Whether any rail, deposit route, or feature is actively provisioning and expected to settle soon.
 * Catches both created `pending` rails and post-approval `setting_up` features before a rail row exists.
 */
export function hasPreparingCapability(user: IUserProfile | null | undefined): boolean {
    const capabilities = user?.capabilities
    if (!capabilities) return false
    if (capabilities.rails?.some((rail) => rail.status === 'pending')) return true
    if (capabilities.routes?.some((route) => route.state === 'pending')) return true
    return hasSettingUpFeature(capabilities.features)
}

export function useUserAutoRefresh({
    user,
    fetchUser,
}: {
    user: IUserProfile | null | undefined
    fetchUser: () => Promise<unknown>
}): void {
    // Subscribe to the submission window so the effect re-runs when it flips.
    // `isInWindow` is also read imperatively from inside the interval body
    // (so the loop can self-terminate the tick after the window expires).
    const { isInWindow } = useSubmissionWindow()

    const hasPreparing = hasPreparingCapability(user)
    const shouldPoll = hasPreparing || isInWindow
    const shouldCatchUpOnFocus = shouldPoll || hasAwaitingProviderUpdate(user)

    // Latest predicate in a ref so the interval body can re-evaluate without
    // restarting the timer.
    const hasPreparingRef = useRef(hasPreparing)
    hasPreparingRef.current = hasPreparing

    // start of the current polling episode; survives effect restarts, resets when polling stops
    const pollingSinceRef = useRef<number | null>(null)
    if (!shouldPoll) pollingSinceRef.current = null
    else pollingSinceRef.current ??= Date.now()

    // Prevent overlapping fetches: if one round-trip is slower than
    // USER_AUTO_REFRESH_INTERVAL_MS, or focus + visibilitychange fire back-to-back,
    // the second trigger is skipped.
    const inFlightRef = useRef(false)

    useEffect(() => {
        if (!shouldCatchUpOnFocus) return

        let cancelled = false
        let timer: ReturnType<typeof setInterval> | null = null

        const triggerRefresh = (skipWhenHidden: boolean, fromFocus = false) => {
            if (cancelled) return
            // app lock engaged: the session is paused, not over — skip the
            // tick without tearing the interval down
            if (getLockState() === 'locked') return
            if (skipWhenHidden && typeof document !== 'undefined' && document.hidden) return
            if (!fromFocus && !hasPreparingRef.current && !isInSubmissionWindow()) {
                if (timer) clearInterval(timer)
                timer = null
                return
            }
            if (inFlightRef.current) return
            inFlightRef.current = true
            fetchUser()
                .catch(() => {
                    // Errors surface via the user query itself — swallow here purely
                    // so the interval body doesn't throw unhandled rejections.
                })
                .finally(() => {
                    inFlightRef.current = false
                })
        }

        const tick = () => triggerRefresh(true, false)
        const fastMsLeft = shouldPoll
            ? (pollingSinceRef.current ?? Date.now()) + USER_AUTO_REFRESH_FAST_WINDOW_MS - Date.now()
            : 0
        if (shouldPoll) {
            timer = setInterval(
                tick,
                fastMsLeft > 0 ? USER_AUTO_REFRESH_INTERVAL_MS : USER_AUTO_REFRESH_SLOW_INTERVAL_MS
            )
        }
        const slowDownTimer =
            shouldPoll && fastMsLeft > 0
                ? setTimeout(() => {
                      if (!timer) return
                      clearInterval(timer)
                      timer = setInterval(tick, USER_AUTO_REFRESH_SLOW_INTERVAL_MS)
                  }, fastMsLeft)
                : null

        const handleFocus = () => triggerRefresh(true, true)
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') triggerRefresh(false, true)
        }

        if (typeof window !== 'undefined') window.addEventListener('focus', handleFocus)
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', handleVisibilityChange)

        return () => {
            cancelled = true
            if (timer) clearInterval(timer)
            if (slowDownTimer) clearTimeout(slowDownTimer)
            if (typeof window !== 'undefined') window.removeEventListener('focus', handleFocus)
            if (typeof document !== 'undefined')
                document.removeEventListener('visibilitychange', handleVisibilityChange)
        }
    }, [shouldPoll, shouldCatchUpOnFocus, fetchUser])
}
