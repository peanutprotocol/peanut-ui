'use client'

import { useEffect } from 'react'
import { useAuth } from '@/context/authContext'
import { retryXAppMeasurement, startXAppMeasurement } from '@/services/x-app-measurement'

export function XAppMeasurementBootstrap() {
    const userId = useAuth().user?.user.userId
    useEffect(() => {
        const retry = () => {
            void startXAppMeasurement()
            if (userId) void retryXAppMeasurement(userId).catch(() => undefined)
        }
        retry()
        window.addEventListener('online', retry)
        return () => window.removeEventListener('online', retry)
    }, [userId])
    return null
}
