'use client'

import { useCallback, useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import { useWebSocket } from '@/hooks/useWebSocket'
import { RAIN_CARD_OVERVIEW_QUERY_KEY } from '@/hooks/useRainCardOverview'
import { isInSubmissionWindow } from '@/hooks/useSubmissionWindow'
import { hasPreparingCapability } from '@/hooks/useUserAutoRefresh'
import {
    LIMITS,
    MANTECA_LIMIT_INCREASE,
    PIX_PAY,
    REQUEST_FULFILLMENT,
    TRANSACTIONS,
    USER,
} from '@/constants/query.consts'
import type { RainCardBalanceChangedData } from '@/services/websocket'
import type { PixPayment } from '@/services/pix'
import { isPixPaymentOpen } from '@/features/payments/flows/qr-pay/pixPaymentOpen'

// One webhook can move several rails, and each moved rail is its own push, all
// within milliseconds. Pushes inside this window share one GET /users/me.
const USER_REFRESH_WINDOW_MS = 500

/**
 * The one socket listener that refreshes cached queries. Mounted once in
 * AppFlowProviders; renders nothing.
 *
 * These invalidations used to run in every listener. useRainCardOverview opened
 * one per consumer, and useWallet reaches it, so dozens were live on home: one
 * ping made each invalidate, each invalidation restarted the history fetch, and
 * on 2026-09-24 one ping sent ~100 identical GET /users/history in half a
 * second, which drove the staging database into an OOM kill.
 */
export function SocketQueryRefresh() {
    const { user } = useAuth()
    const queryClient = useQueryClient()
    const userId = user?.user?.userId
    const userRef = useRef(user)
    userRef.current = user
    const hasConnectedRef = useRef(false)

    // Default cancelRefetch (true) on purpose: a fetch already in flight when
    // the ping arrives started before the change and may lack the new row, so
    // it is aborted and restarted rather than joined.
    const refetchRequestFulfillment = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: [REQUEST_FULFILLMENT] })
    }, [queryClient])

    // Home and Activity already handle typed pushes while mounted. Mark their other
    // caches stale so returning within the 30-second cache window reads the new row.
    const handleHistoryEntry = useCallback(() => {
        refetchRequestFulfillment()
        void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS], type: 'inactive', refetchType: 'none' })
        void queryClient.invalidateQueries({ queryKey: ['balance'], type: 'inactive', refetchType: 'none' })
    }, [queryClient, refetchRequestFulfillment])

    // [TRANSACTIONS] covers the history list and every history entry read (useHistoryEntry). A Pix QR
    // payment's read is not under it, and its screen waits on that read: after a ping an open payment
    // reads its result now, not at its next poll. A final one is not read again: the ping can be for
    // any entry, and a paid read gets its own single re-read for the reward.
    const refetchHistoryAndBalance = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
        queryClient.invalidateQueries({
            queryKey: [PIX_PAY],
            predicate: (query) => isPixPaymentOpen(query.state.data as PixPayment | undefined),
        })
        queryClient.invalidateQueries({ queryKey: ['balance'] })
        refetchRequestFulfillment()
    }, [queryClient, refetchRequestFulfillment])

    const refetchRainOverview = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY, userId] })
    }, [queryClient, userId])

    // The Home card and Profile tasks come from `/users/me`, so a rail or ToS
    // change must refetch the user. Screens that show KYC state refetch it on
    // a KYC status push, but a Bridge endorsement change moves only a rail and
    // sends no status push.
    const userRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const scheduleUserRefresh = useCallback(() => {
        if (userRefreshTimerRef.current) return
        userRefreshTimerRef.current = setTimeout(() => {
            userRefreshTimerRef.current = null
            // Default cancelRefetch, as above: a read already in flight is
            // restarted. While the app lock disables the user query, this only
            // marks it stale, and it refetches on unlock.
            queryClient.invalidateQueries({ queryKey: [USER] })
            queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
            refetchRainOverview()
        }, USER_REFRESH_WINDOW_MS)
    }, [queryClient, refetchRainOverview])

    // A window opened for one session must not refetch after logout or an
    // account switch.
    useEffect(() => {
        hasConnectedRef.current = false
        return () => {
            if (userRefreshTimerRef.current) clearTimeout(userRefreshTimerRef.current)
            userRefreshTimerRef.current = null
        }
    }, [userId])

    // Reconnecting after returning from native Sumsub SDK or app background can miss
    // a `user_rail_status_changed` event emitted while disconnected. Initial connect
    // only refreshes when provisioning is already underway so cold app opens stay quiet.
    const handleConnect = useCallback(() => {
        refetchRequestFulfillment()
        const isReconnect = hasConnectedRef.current
        hasConnectedRef.current = true
        if (isReconnect) {
            void queryClient.invalidateQueries({ queryKey: [MANTECA_LIMIT_INCREASE] })
            void queryClient.invalidateQueries({ queryKey: [LIMITS] })
        }
        if (isReconnect || hasPreparingCapability(userRef.current) || isInSubmissionWindow()) {
            scheduleUserRefresh()
        }
    }, [queryClient, refetchRequestFulfillment, scheduleUserRefresh])

    const handleRainCardBalanceChanged = useCallback(
        (_data: RainCardBalanceChangedData) => {
            refetchRainOverview()
            // Rain pulls every card payment out of the smart account, so a card
            // event moves the wallet balance too. Refresh both so the spendable
            // sum doesn't wait for useBalance's next 30s poll.
            queryClient.invalidateQueries({ queryKey: ['balance'] })
        },
        [refetchRainOverview, queryClient]
    )

    const handleMantecaKycStatusUpdate = useCallback(
        (status: string) => {
            if (status === 'LIMIT_INCREASE_UPDATED') {
                void queryClient.invalidateQueries({ queryKey: [LIMITS] })
                void queryClient.invalidateQueries({ queryKey: [MANTECA_LIMIT_INCREASE] })
                scheduleUserRefresh()
            }
        },
        [queryClient, scheduleUserRefresh]
    )

    useWebSocket({
        username: user?.user?.username ?? undefined,
        autoConnect: !!userId,
        onRefetchRequested: refetchHistoryAndBalance,
        onHistoryEntry: handleHistoryEntry,
        onConnect: handleConnect,
        onRailStatusUpdate: scheduleUserRefresh,
        onTosUpdate: scheduleUserRefresh,
        onMantecaKycStatusUpdate: handleMantecaKycStatusUpdate,
        onRainCardBalanceChanged: handleRainCardBalanceChanged,
    })

    return null
}
