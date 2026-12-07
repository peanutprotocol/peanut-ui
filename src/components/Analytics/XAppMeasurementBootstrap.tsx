'use client'

import { useEffect } from 'react'
import { startXAppMeasurement } from '@/services/x-app-measurement'

/** Reports the Android install once; a settled install makes no request. */
export function XAppMeasurementBootstrap() {
    useEffect(() => {
        const start = () => void startXAppMeasurement()
        start()
        window.addEventListener('online', start)
        return () => window.removeEventListener('online', start)
    }, [])
    return null
}
