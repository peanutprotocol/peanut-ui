'use client'

import { useEffect } from 'react'
import { useAuth } from '@/context/authContext'
import { useServerAttention } from '@/features/attention/serverAttention'
import { isIOSNative } from '@/utils/capacitor'
import { syncSkanConversion } from '@/utils/skan-conversion'

/**
 * Syncs server-driven SKAdNetwork 4 conversion values on iOS native (TASK-25637):
 * on launch, auth/deposit updates, and app foreground (for SKAN 4 Window 2/3 re-assertion).
 */
export function useSkanConversion() {
    const userId = useAuth().user?.user.userId
    const firstDepositReceived = useServerAttention()?.facts?.firstDepositReceived

    useEffect(() => {
        void syncSkanConversion(userId)
    }, [userId, firstDepositReceived])

    useEffect(() => {
        if (!isIOSNative()) return
        const onVisible = () => {
            if (document.visibilityState === 'visible') void syncSkanConversion(userId)
        }
        document.addEventListener('visibilitychange', onVisible)
        let active = true
        let removeAppListener: (() => void) | null = null
        void import('@capacitor/app')
            .then(({ App }) =>
                App.addListener('appStateChange', ({ isActive }) => {
                    if (isActive) void syncSkanConversion(userId)
                })
            )
            .then((handle) => {
                if (!active) void handle.remove()
                else removeAppListener = () => void handle.remove()
            })
            .catch(() => {})
        return () => {
            active = false
            document.removeEventListener('visibilitychange', onVisible)
            removeAppListener?.()
        }
    }, [userId])
}
