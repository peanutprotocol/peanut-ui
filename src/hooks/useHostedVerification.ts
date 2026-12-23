'use client'

import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { useCallback, useEffect, useRef, useState } from 'react'
import { refreshKycState, startHostedVerification } from '@/app/actions/sumsub'
import { useAuth } from '@/context/authContext'
import { markSubmitted } from '@/hooks/useSubmissionWindow'
import { IN_APP_BROWSER_CLOSED_EVENT, isNativeBridge, openExternalUrl } from '@/utils/capacitor'
import { reserveDetachedTab } from '@/utils/reserved-tab'

/**
 * Drives the handoff to a provider's hosted verification page and the wait for
 * the user to come back from it. Serves both `bridge-hosted` (Bridge/Persona)
 * and `rain-hosted` (Rain's card-member portal) — the same top-level-tab
 * handoff applies to any third-party page that can't be iframed.
 *
 * `start` must be called STRAIGHT out of a click handler — it reserves the tab
 * synchronously, inside the user-activation window (see below).
 *
 * A return from a hosted check (`bridge-hosted` or `rain-hosted`) opens ONE
 * settle window per launch: the app asks the API to expedite the provider
 * poll, re-arms the shared user poller (the submission window, 4s refetches
 * with an in-flight guard), triggers any caller `onRefresh`, and repeats at
 * 20s and 40s until the task clears or a minute passes. Nothing else reports
 * the result — the provider's page may not hand the user back and a webhook
 * can arrive late or never. Without the window a finished check looked like
 * nothing had happened, and users ran it again (TASK-22818, TASK-26087). Any
 * signal before a launch or inside an open window is one refetch.
 */
interface HostedVerification {
    /** Call STRAIGHT out of a click — the tab reservation needs the gesture. */
    start: () => Promise<void>
    isStarting: boolean
    /** Friendly copy for a failed launch; never the raw server detail. */
    error: string | null
    /** The user came back from the provider and the app is still waiting for the result. */
    isSettling: boolean
    /** The settle window ended with the task still pending — say so, don't re-offer silently. */
    stillPendingAfterReturn: boolean
    /** The provider's page was opened from this screen at least once: a return is now expected. */
    opened: boolean
}

interface HostedVerificationOptions {
    /**
     * Whether the task this screen serves is still pending. Ends the settle
     * window early when it clears. Screens with no task in scope leave it
     * `true`, so the window runs to its end.
     */
    taskPending?: boolean
    /**
     * Whether the query backing `taskPending` is still loading. Keeps a fresh
     * mount return (`?rain_return=1`) from closing the settle window before the
     * first capabilities read arrives.
     */
    isLoading?: boolean
    /**
     * Additional refresh invoked alongside `fetchUser()` during the settle
     * window and on return (e.g. invalidating the Rain card overview query so
     * `/card` stays in sync with `fetchUser()`).
     */
    onRefresh?: () => void
}

/** The settle window, and when inside it the app nudges the API and the poller again. */
const SETTLE_WINDOW_MS = 60_000
const SETTLE_NUDGES_MS = [20_000, 40_000]

/**
 * Sends the reserved tab to the hosted check. False when the browser refuses
 * (a handle it has cut off throws on `location`), so the caller can fall back
 * to this tab instead of showing an error the user cannot get past.
 */
function navigateReservedTab(tab: Window, url: string): boolean {
    try {
        tab.location.href = url
        return true
    } catch (error) {
        console.warn('[hosted] reserved tab refused navigation; using this tab', error)
        return false
    }
}

export function useHostedVerification(
    actionKey: 'bridge-hosted' | 'rain-hosted' = 'bridge-hosted',
    { taskPending = true, isLoading = false, onRefresh }: HostedVerificationOptions = {}
): HostedVerification {
    const { fetchUser } = useAuth()
    const [isStarting, setIsStarting] = useState(false)
    const [awaitingReturn, setAwaitingReturn] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [isSettling, setIsSettling] = useState(false)
    const [stillPendingAfterReturn, setStillPendingAfterReturn] = useState(false)
    // Synchronous re-entry guard. `isStarting` is React state, set a tick later,
    // so a fast second tap (Capacitor especially) re-enters start() before the
    // disable takes effect and reserves/opens a SECOND portal tab. The ref
    // blocks the duplicate in the same tick; reset on every exit path via finally.
    const startingRef = useRef(false)
    // Return-leg bookkeeping. `startedRef`: a launch happened since mount, so a
    // return signal is a return (a BFCache restore or a tab switch before any
    // launch is not). `windowOpenRef`: one settle window per launch; later
    // signals inside it only refetch. `expediteRef`: stop asking the API once
    // it answers that there is nothing to expedite. `timersRef`: the window's
    // timers, so unmount and a new launch can clear them.
    const startedRef = useRef(false)
    const windowOpenRef = useRef(false)
    const expediteRef = useRef(true)
    const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])
    const taskPendingRef = useRef(taskPending)
    const isLoadingRef = useRef(isLoading)
    const onRefreshRef = useRef(onRefresh)
    onRefreshRef.current = onRefresh
    const rainReturnCheckedRef = useRef(false)

    const clearTimers = useCallback(() => {
        for (const timer of timersRef.current) clearTimeout(timer)
        timersRef.current = []
    }, [])
    const closeWindow = useCallback(
        (stillPending: boolean) => {
            windowOpenRef.current = false
            clearTimers()
            setIsSettling(false)
            setStillPendingAfterReturn(stillPending)
        },
        [clearTimers]
    )

    // One nudge: re-arm the shared user poller, ask the API to expedite the
    // provider poll unless it already said there is nothing to expedite, then
    // refetch once right away. All best effort.
    const nudge = useCallback(async () => {
        markSubmitted()
        if (expediteRef.current) {
            const { expedited } = await refreshKycState()
            if (!expedited) expediteRef.current = false
        }
        onRefreshRef.current?.()
        await fetchUser().catch(() => undefined)
    }, [fetchUser])

    const onReturn = useCallback(() => {
        if (!startedRef.current || windowOpenRef.current || (!taskPendingRef.current && !isLoadingRef.current)) {
            if (!taskPendingRef.current && !isLoadingRef.current) startedRef.current = false
            onRefreshRef.current?.()
            void fetchUser().catch(() => undefined)
            return
        }
        // One window per launch: the launch is consumed here, so a signal after
        // the window closes is one refetch until the user starts again.
        startedRef.current = false
        windowOpenRef.current = true
        expediteRef.current = true
        setStillPendingAfterReturn(false)
        setIsSettling(true)
        void nudge()
        timersRef.current = [
            ...SETTLE_NUDGES_MS.map((ms) => setTimeout(() => void nudge(), ms)),
            // Wall clock, not round count: a slow request cannot stretch the window.
            setTimeout(() => {
                if (windowOpenRef.current) closeWindow(taskPendingRef.current)
            }, SETTLE_WINDOW_MS),
        ]
    }, [fetchUser, nudge, closeWindow])

    // The task clearing — capabilities re-derived by any refetch — ends the
    // window and drops any stale launch error. Refs are written here, after
    // commit, so timers never read a value from a render React discarded.
    useEffect(() => {
        taskPendingRef.current = taskPending
        isLoadingRef.current = isLoading
        if (!isLoading && !taskPending) {
            if (windowOpenRef.current) closeWindow(false)
            setError(null)
        }
    }, [taskPending, isLoading, closeWindow])

    // Web redirect return from Rain's hosted portal (`/card?rain_return=1`):
    // a full redirect mounts this hook fresh, so `startedRef` from before the
    // navigation is gone. Strip the query param and open the settle window once
    // so `POST /users/kyc/refresh` and `onRefresh` run immediately.
    useEffect(() => {
        if (rainReturnCheckedRef.current || actionKey !== 'rain-hosted' || typeof window === 'undefined') return
        rainReturnCheckedRef.current = true
        const params = new URLSearchParams(window.location.search)
        if (params.get('rain_return') !== '1') return
        params.delete('rain_return')
        const search = params.toString()
        const cleaned = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`
        window.history.replaceState(window.history.state, '', cleaned)
        startedRef.current = true
        onReturn()
    }, [actionKey, onReturn])

    useEffect(() => () => clearTimers(), [clearTimers])

    const start = useCallback(async () => {
        if (startingRef.current) return
        startingRef.current = true
        try {
            setError(null)
            if (windowOpenRef.current) closeWindow(false)
            setStillPendingAfterReturn(false)
            // NOT an iframe: `bridge.withpersona.com` serves
            // `X-Frame-Options: SAMEORIGIN`, so embedding it rendered
            // "refused to connect" for EVERY user. It has to be a real
            // top-level page (native: the in-app browser). Bridge's ToS link
            // (`compliance.bridge.xyz`) sends no framing header, which is why
            // BridgeTosStep keeps its iframe.
            //
            // On web, reserve the tab HERE — synchronously, inside the click's
            // user-activation window. Fetching the link takes ~800ms, and a
            // window.open() after that await is no longer gesture-initiated,
            // so Safari/Firefox block it — the same "nothing happens" symptom
            // this PR exists to fix. The reserved tab is navigated once the
            // URL lands, and closed if it never does.
            // isNativeBridge(), not isCapacitor(): the latter is also true for
            // any build carrying NEXT_PUBLIC_CAPACITOR_BUILD (vercel previews),
            // where the native apis don't exist and we'd skip the reservation
            // in a real browser.
            const native = isNativeBridge()
            const reservedTab = native ? null : reserveDetachedTab()

            setIsStarting(true)
            let url: string | undefined
            let nothingOwed: true | undefined
            try {
                ;({ url, nothingOwed } = await startHostedVerification(actionKey))
            } catch (error) {
                Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'hosted_launch' } })
                // The action body catches its own errors, but a server action
                // can still REJECT at the transport layer — a dropped network,
                // or a deploy invalidating the action id mid-flight. Without
                // this the button stays on "Loading..." forever and the blank
                // reserved tab is orphaned.
                reservedTab?.close()
                console.error(`[hosted:${actionKey}] start-action rejected`, error)
                setError("We couldn't start the verification. Please try again in a moment.")
                return
            } finally {
                setIsStarting(false)
            }
            if (nothingOwed) {
                // Bridge asks for nothing more: no page to open. Wait for the
                // result as after a return, so the task clears in place.
                reservedTab?.close()
                startedRef.current = true
                onReturn()
                return
            }
            if (!url) {
                // Friendly copy regardless of the server detail (a 403 here just
                // means the action aged out); refetch so a stale entry point
                // self-corrects.
                reservedTab?.close()
                setError("We couldn't start the verification. Please try again in a moment.")
                onRefreshRef.current?.()
                void fetchUser().catch(() => undefined)
                return
            }
            try {
                if (native) {
                    await openExternalUrl(url)
                } else if (reservedTab && !reservedTab.closed && navigateReservedTab(reservedTab, url)) {
                    // `.closed` matters: assigning href to a closed window is a
                    // silent no-op, so without this the user would tap and see
                    // nothing — the very failure this PR removes.
                } else {
                    // No usable tab: pop-ups were blocked, the user closed the
                    // blank tab while we fetched, or the browser refused to
                    // navigate it (TASK-22169). Same-tab
                    // navigation is never gesture-gated, so it always lands.
                    // A BFCache restore is this path's return leg, so the
                    // launch is armed before navigating away.
                    reservedTab?.close()
                    startedRef.current = true
                    window.location.href = url
                    return
                }
            } catch (error) {
                Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'hosted_launch' } })
                reservedTab?.close()
                console.error(`[hosted:${actionKey}] failed to open hosted verification`, error)
                setError("We couldn't open the verification. Please try again in a moment.")
                return
            }
            // Armed only by a handoff that happened: a failed launch must not
            // turn the next tab switch or restore into a settle window.
            startedRef.current = true
            setAwaitingReturn(true)
        } finally {
            startingRef.current = false
        }
    }, [fetchUser, actionKey, closeWindow, onReturn])

    // The same-tab fallback navigates THIS tab away, so the listener below is
    // never armed for it — and a Back that restores from BFCache re-runs no
    // effects at all. `refetchOnWindowFocus` does fire on that restore, but the
    // user query carries staleTime 5m (hooks/query/user.ts) and TanStack skips
    // it as fresh, so a user who just finished the check would still read as
    // having the task. `refetch` ignores staleness, which is the point.
    useEffect(() => {
        const onPageShow = (event: PageTransitionEvent) => {
            if (event.persisted) onReturn()
        }
        window.addEventListener('pageshow', onPageShow)
        return () => window.removeEventListener('pageshow', onPageShow)
    }, [onReturn])

    // Nothing polls for this cohort — the ~4s user auto-refresh only runs
    // while a rail is `pending`, and these are `requires-info` — so pick the
    // result up when the user comes back from the hosted flow.
    //
    // Deliberately NOT one-shot: the first return is often incidental (a quick
    // tab switch back, or Persona telling them to continue on their phone).
    // Burning the single refetch there would leave the screen stale forever,
    // so we keep listening for as long as this screen is mounted.
    useEffect(() => {
        if (!awaitingReturn) return
        const refresh = onReturn

        if (isNativeBridge()) {
            // Android WebViews don't reliably fire `visibilitychange` on
            // resume — the same defect that makes useNativePlugins drive
            // TanStack's focusManager off `appStateChange`. The in-app
            // browser's own close event is the precise signal here. On iOS a
            // universal-link return closes the sheet programmatically
            // (useNativeAppLinks → closeInAppBrowser), which never emits
            // `browserFinished`, hence the document event as well.
            let disposed = false
            let remove: (() => void) | undefined
            document.addEventListener(IN_APP_BROWSER_CLOSED_EVENT, refresh)
            void import('@capacitor/browser')
                .then(({ Browser }) => Browser.addListener('browserFinished', refresh))
                .then((handle) => {
                    // Cleanup can run while the dynamic import is still in
                    // flight; without this the listener registers after the
                    // fact and nobody ever removes it.
                    if (disposed) handle.remove()
                    else remove = () => handle.remove()
                })
                .catch((error) => console.error(`[hosted:${actionKey}] browserFinished listener failed`, error))
            return () => {
                disposed = true
                remove?.()
                document.removeEventListener(IN_APP_BROWSER_CLOSED_EVENT, refresh)
            }
        }

        const onVisible = () => {
            if (document.visibilityState === 'visible') refresh()
        }
        document.addEventListener('visibilitychange', onVisible)
        return () => document.removeEventListener('visibilitychange', onVisible)
    }, [awaitingReturn, onReturn, actionKey])

    return { start, isStarting, error, isSettling, stillPendingAfterReturn, opened: awaitingReturn }
}
