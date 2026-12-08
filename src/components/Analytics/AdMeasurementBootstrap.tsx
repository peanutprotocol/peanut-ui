'use client'

import { useEffect } from 'react'
import { resendPendingPreference, startAdMeasurement } from '@/services/ad-measurement'

/** Reports the Android install once, and sends an unanswered preference again; a settled state makes no request. */
export function AdMeasurementBootstrap() {
    useEffect(() => {
        const start = () => void Promise.all([startAdMeasurement(), resendPendingPreference()])
        start()
        window.addEventListener('online', start)
        return () => window.removeEventListener('online', start)
    }, [])
    return null
}
