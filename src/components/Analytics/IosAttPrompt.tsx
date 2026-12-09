'use client'

import ActionModal from '@/components/Global/ActionModal'
import { useAuth } from '@/context/authContext'
import {
    isAdMeasurementRegionEnabled,
    persistIosAttPreference,
    supportsIosAdMeasurement,
} from '@/services/ad-measurement'
import { getTrackingAuthorizationStatus, requestTrackingAuthorization } from '@/utils/ios-attribution'
import { useEffect, useRef, useState } from 'react'

export const ATT_PROMPTED_STORAGE_KEY = 'peanut.att.prompted'

/**
 * Post-signup iOS App Tracking Transparency (ATT) 1-step pre-prompt (TASK-25821).
 *
 * Shown at most once per install on first authenticated Home load on native iOS:
 * - Gated off in EU/EEA/UK/CH (via `/app-events/config` `enabled: false`).
 * - If OS ATT status is already determined (`authorized` / `denied` / `restricted`),
 *   syncs status silently without showing the modal.
 * - On "Continue", triggers the native iOS ATT system dialog and persists `attStatus`
 *   (and IDFA ONLY when `authorized`) to `ad_measurement_preferences`.
 */
export function IosAttPrompt() {
    const userId = useAuth().user?.user.userId
    const [visible, setVisible] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const checkedRef = useRef(false)

    useEffect(() => {
        if (!userId || checkedRef.current || !supportsIosAdMeasurement()) return
        checkedRef.current = true
        let cancelled = false

        void (async () => {
            try {
                const { Preferences } = await import('@capacitor/preferences')
                const { value: prompted } = await Preferences.get({ key: ATT_PROMPTED_STORAGE_KEY })
                if (prompted === 'true' || cancelled) return

                const current = await getTrackingAuthorizationStatus()
                if (cancelled) return

                if (current.status !== 'not_determined') {
                    await Preferences.set({ key: ATT_PROMPTED_STORAGE_KEY, value: 'true' })
                    await persistIosAttPreference(userId, current)
                    return
                }

                // Gate off in EU/EEA/UK where GDPR consent applies.
                const regionEnabled = await isAdMeasurementRegionEnabled()
                if (!regionEnabled || cancelled) return

                setVisible(true)
            } catch {
                // Non-blocking: never interrupt Home if native Preferences or network fails.
            }
        })()

        return () => {
            cancelled = true
        }
    }, [userId])

    const markPrompted = async () => {
        try {
            const { Preferences } = await import('@capacitor/preferences')
            await Preferences.set({ key: ATT_PROMPTED_STORAGE_KEY, value: 'true' })
        } catch {
            // Best effort
        }
    }

    const handleContinue = async () => {
        if (!userId || submitting) return
        setSubmitting(true)
        try {
            await markPrompted()
            setVisible(false)
            const result = await requestTrackingAuthorization()
            await persistIosAttPreference(userId, result)
        } finally {
            setSubmitting(false)
        }
    }

    const handleDismiss = async () => {
        if (submitting) return
        setVisible(false)
        await markPrompted()
        if (userId) {
            await persistIosAttPreference(userId, { status: 'not_determined' })
        }
    }

    if (!visible) return null

    return (
        <ActionModal
            visible={visible}
            onClose={() => void handleDismiss()}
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
                {
                    text: 'Not now',
                    onClick: () => void handleDismiss(),
                    variant: 'ghost',
                    disabled: submitting,
                },
            ]}
            data-testid="ios-att-preprompt-modal"
        />
    )
}
