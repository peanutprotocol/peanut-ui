'use client'

import { useEffect } from 'react'
import { resendPendingPreference, startXAppMeasurement } from '@/services/x-app-measurement'

/** Reports the Android install once, and sends an unanswered preference again; a settled state makes no request. */
export function XAppMeasurementBootstrap() {
    useEffect(() => {
        const start = () => void Promise.all([startXAppMeasurement(), resendPendingPreference()])
        start()
        window.addEventListener('online', start)
        return () => window.removeEventListener('online', start)
    }, [])
    return null
}
