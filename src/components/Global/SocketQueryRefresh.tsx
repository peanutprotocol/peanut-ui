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
import type { HistoryEntry } from '@/hooks/useTransactionHistory'
import { useLiveBalanceRefresh } from './useLiveBalanceRefresh'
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
    const { changed, catchUp } = useLiveBalanceRefresh(userId)

    // Default cancelRefetch (true) on purpose: a fetch already in flight when
    // the ping arrives started before the change and may lack the new row, so
    // it is aborted and restarted rather than joined.
    const refetchRequestFulfillment = useCallback(() => {
        void queryClient.invalidateQueries({ queryKey: [REQUEST_FULFILLMENT] })
    }, [queryClient])

    // Activity merges typed entries directly into its paged feed. Other screens and
    // the wallet must still refresh when Home is not mounted.
    const handleHistoryEntry = useCallback(
        (entry: HistoryEntry) => {
            refetchRequestFulfillment()
            void queryClient.invalidateQueries(
                {
                    queryKey: [TRANSACTIONS],
                    predicate: (query) => query.queryKey[1] !== 'infinite' || !query.isActive(),
                },
                { cancelRefetch: false }
            )
            const status = entry.status?.toUpperCase()
            if (
                status === 'COMPLETED' ||
                status === 'CLAIMED' ||
                status === 'REFUNDED' ||
                status === 'RETURNED' ||
                (entry.extraData?.kind === 'ONRAMP' && status === 'PAYMENT_PROCESSED')
            ) {
                changed()
            }
        },
        [queryClient, refetchRequestFulfillment, changed]
    )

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
        changed()
        refetchRequestFulfillment()
    }, [queryClient, refetchRequestFulfillment, changed])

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
        const cardKey = [RAIN_CARD_OVERVIEW_QUERY_KEY, userId]
        const cardVersion = queryClient.getQueryState(cardKey)?.dataUpdateCount
        userRefreshTimerRef.current = setTimeout(() => {
            userRefreshTimerRef.current = null
            // Default cancelRefetch, as above: a read already in flight is
            // restarted. While the app lock disables the user query, this only
            // marks it stale, and it refetches on unlock.
            queryClient.invalidateQueries({ queryKey: [USER] })
            queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
            // A reconnect can already have refreshed the card in this window.
            if (queryClient.getQueryState(cardKey)?.dataUpdateCount === cardVersion) refetchRainOverview()
        }, USER_REFRESH_WINDOW_MS)
    }, [queryClient, refetchRainOverview, userId])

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
            catchUp()
            void queryClient.invalidateQueries({ queryKey: [MANTECA_LIMIT_INCREASE] })
            void queryClient.invalidateQueries({ queryKey: [LIMITS] })
        }
        if (isReconnect || hasPreparingCapability(userRef.current) || isInSubmissionWindow()) {
            scheduleUserRefresh()
        }
    }, [queryClient, refetchRequestFulfillment, scheduleUserRefresh, catchUp])

    const handleRainCardBalanceChanged = useCallback(() => {
        changed(true)
        void queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] }, { cancelRefetch: false })
    }, [changed, queryClient])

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
