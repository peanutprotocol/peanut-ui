'use client'

import { useEffect } from 'react'
import { resendPendingPreference, startAdMeasurement, startIosInstallAttribution } from '@/services/ad-measurement'

/** Reports native installs once (Android GAID/referrers, iOS AdServices token) and resends unanswered preferences. */
export function AdMeasurementBootstrap() {
    useEffect(() => {
        const start = () =>
            void Promise.all([startAdMeasurement(), startIosInstallAttribution(), resendPendingPreference()])
        start()
        window.addEventListener('online', start)
        return () => window.removeEventListener('online', start)
    }, [])
    return null
}
