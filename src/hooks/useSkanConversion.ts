'use client'

import { useEffect } from 'react'
import { useAuth } from '@/context/authContext'
import { useServerAttention } from '@/features/attention/serverAttention'
import { enrollIOSAdMeasurement } from '@/services/x-ios-ad-measurement'
import { syncSkanConversion } from '@/utils/skan-conversion'

/**
 * Reports App Store install and first own deposit to SKAdNetwork (TASK-25637).
 * firstDepositReceived is the server's completed ONRAMP or CRYPTO_DEPOSIT fact.
 * Also enrolls a new iOS account, so the API sends its first deposit to X.
 */
export function useSkanConversion() {
    const firstDepositReceived = useServerAttention()?.facts?.firstDepositReceived
    const { userId, createdAt } = useAuth().user?.user ?? {}
    useEffect(() => {
        void syncSkanConversion(firstDepositReceived)
    }, [firstDepositReceived])
    useEffect(() => {
        if (userId && createdAt) void enrollIOSAdMeasurement(userId, createdAt)
    }, [userId, createdAt])
}
