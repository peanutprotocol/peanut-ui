'use client'

import ActionModal from '@/components/Global/ActionModal'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useAuth } from '@/context/authContext'
import {
    getAdMeasurement,
    isAdMeasurementRegionEnabled,
    persistIosAttPreference,
    supportsIosAdMeasurement,
} from '@/services/ad-measurement'
import { type AttResult, getTrackingAuthorizationStatus, requestTrackingAuthorization } from '@/utils/ios-attribution'
import posthog from 'posthog-js'
import { useEffect, useRef, useState } from 'react'

export const ATT_PROMPTED_STORAGE_KEY = 'peanut.att.prompted'
export const ATT_SYNCED_STORAGE_KEY = 'peanut.att.synced'

function attFingerprint(result: AttResult): string {
    return `${result.status}:${result.status === 'authorized' ? (result.idfa ?? '') : ''}`
}

async function readSyncedMap(): Promise<Record<string, string>> {
    try {
        const { Preferences } = await import('@capacitor/preferences')
        const { value } = await Preferences.get({ key: ATT_SYNCED_STORAGE_KEY })
        if (!value) return {}
        const parsed: unknown = JSON.parse(value)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
        const out: Record<string, string> = {}
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof v === 'string') out[k] = v
        }
        return out
    } catch {
        return {}
    }
}

async function recordSynced(userId: string, result: AttResult): Promise<void> {
    try {
        const current = await readSyncedMap()
        current[userId] = attFingerprint(result)
        const { Preferences } = await import('@capacitor/preferences')
        await Preferences.set({ key: ATT_SYNCED_STORAGE_KEY, value: JSON.stringify(current) })
    } catch {
        // Best effort: next launch/foreground will safely reconcile again.
    }
}

async function markPrompted(): Promise<void> {
    try {
        const { Preferences } = await import('@capacitor/preferences')
        await Preferences.set({ key: ATT_PROMPTED_STORAGE_KEY, value: 'true' })
    } catch {
        // Best effort
    }
}

async function persistAndRecord(userId: string, result: AttResult): Promise<boolean> {
    const saved = await persistIosAttPreference(userId, result)
    if (!saved) return false
    // A refused opt-in returns HTTP 200 `{ enabled: false, available: ... }` (e.g. install not yet accepted).
    // Leave authorized unsynced so later launches/foregrounds retry once the install is eligible.
    if (result.status === 'authorized' && saved.enabled !== true) return false
    await recordSynced(userId, result)
    return true
}

/**
 * Post-signup iOS App Tracking Transparency (ATT) 1-step pre-prompt and
 * OS-status reconciler (TASK-25821).
 *
 * - Pre-prompt modal is shown at most once per install (`ATT_PROMPTED_STORAGE_KEY`),
 *   gated off in EU/EEA/UK/CH via `/app-events/config`. Its only action is Continue,
 *   which opens the OS ATT dialog (Apple Guideline 5.1.1(iv)).
 * - On every authenticated native iOS Home launch, foreground (`appStateChange` /
 *   `visibilitychange`), reconnect (`online`), or account switch, reads the live OS
 *   ATT status and reconciles it with the server when the per-user acknowledged state
 *   differs (e.g. user revoked tracking in iOS Settings, switched accounts, or an
 *   earlier PUT failed while offline).
 * - Never sends an `authorized` status or IDFA when `/app-events/config` disables
 *   the caller's region.
 */
export function IosAttPrompt() {
    const userId = useAuth().user?.user.userId
    const [visible, setVisible] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const submittingRef = useRef(false)
    const shownTrackedRef = useRef(false)

    useEffect(() => {
        if (!visible || shownTrackedRef.current) return
        shownTrackedRef.current = true
        posthog.capture(ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_SHOWN)
    }, [visible])

    useEffect(() => {
        if (!userId || !supportsIosAdMeasurement()) {
            setVisible(false)
            return
        }

        let cancelled = false
        let inFlight = false

        const reconcile = async () => {
            if (cancelled || inFlight || submittingRef.current) return
            inFlight = true
            try {
                const current = await getTrackingAuthorizationStatus()
                if (cancelled) return

                const synced = await readSyncedMap()
                if (cancelled) return

                const alreadySynced = synced[userId] === attFingerprint(current)

                if (current.status !== 'not_determined') {
                    // OS status is already decided: suppress the pre-prompt on this install,
                    // but keep reconciling status/IDFA changes per user.
                    setVisible(false)
                    await markPrompted()
                    if (cancelled || alreadySynced) return

                    // Never send an authorized status or IDFA in a disabled region (EU/EEA/UK/CH).
                    // Passive ATT reconciliation must also never re-enable an account that opted out
                    // in Settings (or was never opted in via an explicit user action).
                    if (current.status === 'authorized') {
                        const [regionEnabled, existing] = await Promise.all([
                            isAdMeasurementRegionEnabled(),
                            getAdMeasurement(userId),
                        ])
                        if (!regionEnabled || cancelled) return
                        if (!existing.enabled) {
                            await recordSynced(userId, current)
                            return
                        }
                    }

                    await persistAndRecord(userId, current)
                    return
                }

                const { Preferences } = await import('@capacitor/preferences')
                const { value: prompted } = await Preferences.get({ key: ATT_PROMPTED_STORAGE_KEY })
                if (cancelled) return

                if (prompted === 'true') {
                    // Pre-prompt was already handled on this install: never re-show the modal,
                    // but retry recording `not_determined` if an earlier write failed or this
                    // account has not been reconciled yet.
                    setVisible(false)
                    if (!alreadySynced) {
                        await persistAndRecord(userId, current)
                    }
                    return
                }

                // Gate off in EU/EEA/UK/CH where GDPR consent applies.
                const regionEnabled = await isAdMeasurementRegionEnabled()
                if (cancelled || submittingRef.current) return
                if (!regionEnabled) {
                    setVisible(false)
                    return
                }

                setVisible(true)
            } catch {
                // Non-blocking: never interrupt Home if native Preferences or network fails.
            } finally {
                inFlight = false
            }
        }

        void reconcile()

        const onVisible = () => {
            if (document.visibilityState === 'visible') void reconcile()
        }
        const onOnline = () => {
            void reconcile()
        }
        document.addEventListener('visibilitychange', onVisible)
        window.addEventListener('online', onOnline)

        let removeNative: (() => void) | undefined
        import('@capacitor/app')
            .then(({ App }) =>
                App.addListener('appStateChange', ({ isActive }) => {
                    if (isActive) void reconcile()
                })
            )
            .then((handle) => {
                if (cancelled) void handle.remove()
                else removeNative = () => void handle.remove()
            })
            .catch(() => {
                // Non-blocking: visibilitychange still covers foreground transitions.
            })

        return () => {
            cancelled = true
            removeNative?.()
            document.removeEventListener('visibilitychange', onVisible)
            window.removeEventListener('online', onOnline)
        }
    }, [userId])

    const handleContinue = async () => {
        if (!userId || submittingRef.current) return
        submittingRef.current = true
        setSubmitting(true)
        posthog.capture(ANALYTICS_EVENTS.IOS_ATT_PREPROMPT_ACTION, { action: 'continue' })
        try {
            // Recheck region right before firing the OS dialog so an open modal cannot
            // request ATT or send IDFA if the device moved into a disabled region or the rollout paused.
            const regionEnabled = await isAdMeasurementRegionEnabled()
            if (!regionEnabled) {
                setVisible(false)
                return
            }
            await markPrompted()
            setVisible(false)
            const result = await requestTrackingAuthorization()
            // Capture only the sanitized ATT status — never include IDFA or device identifiers.
            posthog.capture(ANALYTICS_EVENTS.IOS_ATT_OS_RESULT, { status: result.status })
            if (result.status === 'authorized') {
                const stillEnabled = await isAdMeasurementRegionEnabled()
                if (!stillEnabled) return
            }
            await persistAndRecord(userId, result)
        } finally {
            submittingRef.current = false
            setSubmitting(false)
        }
    }

    if (!visible) return null

    return (
        // Apple Guideline 5.1.1(iv): the pre-prompt may only lead into the OS dialog, so it has
        // one CTA and cannot be dismissed (no Not now, close button, backdrop, Escape or back).
        <ActionModal
            visible={visible}
            onClose={() => undefined}
            preventClose
            hideModalCloseButton
            tone="info"
            icon="shield"
            title="Help us keep Peanut growing"
            description="Allow Peanut to measure which ads bring people to the app. We never sell your data or show third-party ads. You can change this anytime in iOS Settings."
            ctas={[
                {
                    text: 'Continue',
                    onClick: () => void handleContinue(),
                    variant: 'primary',
                    shadowSize: '4',
                    loading: submitting,
                    disabled: submitting,
                },
            ]}
            data-testid="ios-att-preprompt-modal"
        />
    )
}
