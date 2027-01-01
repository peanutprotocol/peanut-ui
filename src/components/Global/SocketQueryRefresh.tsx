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
    const username = user?.user?.username ?? undefined
    const refreshBalance = useLiveBalanceRefresh(userId, username)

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
            const history = queryClient.invalidateQueries(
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
                refreshBalance('payment', history)
            }
        },
        [queryClient, refetchRequestFulfillment, refreshBalance]
    )

    // [TRANSACTIONS] covers the history list and every history entry read (useHistoryEntry). A Pix QR
    // payment's read is not under it, and its screen waits on that read: after a ping an open payment
    // reads its result now, not at its next poll. A final one is not read again: the ping can be for
    // any entry, and a paid read gets its own single re-read for the reward.
    const refetchHistoryAndBalance = useCallback(() => {
        const history = queryClient.invalidateQueries({ queryKey: [TRANSACTIONS] })
        queryClient.invalidateQueries({
            queryKey: [PIX_PAY],
            predicate: (query) => isPixPaymentOpen(query.state.data as PixPayment | undefined),
        })
        refreshBalance('payment', history)
        refetchRequestFulfillment()
    }, [queryClient, refetchRequestFulfillment, refreshBalance])

    // The Home card and Profile tasks come from `/users/me`, so a rail or ToS
    // change must refetch the user. Screens that show KYC state refetch it on
    // a KYC status push, but a Bridge endorsement change moves only a rail and
    // sends no status push.
    const userRefresh = useRef<{ timer: ReturnType<typeof setTimeout>; card: boolean } | null>(null)

    const scheduleUserRefresh = useCallback(
        (card = true) => {
            if (userRefresh.current) {
                userRefresh.current.card ||= card
                return
            }
            const timer = setTimeout(() => {
                const pending = userRefresh.current
                userRefresh.current = null
                // A rail or ToS push can supersede an in-flight read. While the app
                // lock disables the user query this only marks it stale until unlock.
                void queryClient.invalidateQueries({ queryKey: [USER] })
                void queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
                if (pending?.card)
                    void queryClient.invalidateQueries({ queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY, userId] })
            }, USER_REFRESH_WINDOW_MS)
            userRefresh.current = { timer, card }
        },
        [queryClient, userId]
    )

    // A window opened for one session must not refetch after logout or an
    // account switch.
    useEffect(() => {
        hasConnectedRef.current = false
        return () => {
            if (userRefresh.current) clearTimeout(userRefresh.current.timer)
            userRefresh.current = null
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
            refreshBalance('reconnect')
            void queryClient.invalidateQueries({ queryKey: [MANTECA_LIMIT_INCREASE] })
            void queryClient.invalidateQueries({ queryKey: [LIMITS] })
        }
        if (isReconnect || hasPreparingCapability(userRef.current) || isInSubmissionWindow()) {
            // Reconnecting has already started a card read.
            scheduleUserRefresh(!isReconnect)
        }
    }, [queryClient, refetchRequestFulfillment, scheduleUserRefresh, refreshBalance])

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
        username,
        autoConnect: !!userId,
        onRefetchRequested: refetchHistoryAndBalance,
        onHistoryEntry: handleHistoryEntry,
        onConnect: handleConnect,
        onRailStatusUpdate: () => scheduleUserRefresh(),
        onTosUpdate: () => scheduleUserRefresh(),
        onMantecaKycStatusUpdate: handleMantecaKycStatusUpdate,
        onRainCardBalanceChanged: () => refreshBalance('card'),
    })

    return null
}
