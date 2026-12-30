import { focusManager, onlineManager, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { TRANSACTIONS } from '@/constants/query.consts'
import { RAIN_CARD_OVERVIEW_QUERY_KEY } from '@/hooks/useRainCardOverview'
import { getWebSocketInstance } from '@/services/websocket'
import type { RainCardOverview } from '@/services/rain'

// A payment notice can beat the wallet read or the card posting. Share one
// follow-up across a burst, then fall back to the usual 30s balance check.
const CHECK_AGAIN_MS = 1800
const join = { cancelRefetch: false }
const wallet = { queryKey: ['balance'] }
const recent = { queryKey: [TRANSACTIONS, 'latest'] }

export function useLiveBalanceRefresh(userId: string | undefined, username: string | undefined) {
    const client = useQueryClient()
    const followUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    const refresh = useCallback(
        (reason: 'payment' | 'card' | 'reconnect' | 'resume', history?: Promise<void>) => {
            if (!userId) return
            const card = { queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY, userId] }
            // A return can miss a push even within the 30s cache window. A second
            // read is only needed if we joined a request from before the return.
            const checkAgain =
                reason === 'payment' ||
                reason === 'card' ||
                client.isFetching(wallet) ||
                client.isFetching(card) ||
                client.isFetching(recent)

            const readBalance = () => {
                const overview = client.getQueryData<RainCardOverview>(card.queryKey)
                // On reconnect the user may have gained a card while away.
                const readCard =
                    reason === 'card' ||
                    reason === 'reconnect' ||
                    overview?.status?.hasApplication ||
                    client.getQueryState(card.queryKey)?.status === 'error'
                // useWallet holds the previous total until both sources settle.
                return Promise.all([
                    client.invalidateQueries(wallet, join),
                    readCard && client.invalidateQueries(card, join),
                ])
            }
            const first = readBalance()
            const activity = history ?? client.invalidateQueries({ queryKey: [TRANSACTIONS] }, join)
            if (!checkAgain) return

            clearTimeout(followUp.current)
            const timer = setTimeout(() => {
                // A slow Activity response must not hold up a balance correction,
                // and neither follow-up may outlive its session or a newer notice.
                void first.then(() => {
                    if (followUp.current === timer) void readBalance()
                })
                void activity.then(() => {
                    if (followUp.current === timer) void client.invalidateQueries(recent, join)
                })
            }, CHECK_AGAIN_MS)
            followUp.current = timer
        },
        [client, userId]
    )

    useEffect(() => {
        if (!userId) return
        // The native app forwards appStateChange to this same focus manager.
        const ready = () => focusManager.isFocused() && onlineManager.isOnline()
        let active = ready()
        const onChange = () => {
            const previous = active
            active = ready()
            if (!previous && active) {
                getWebSocketInstance(username)?.resume()
                refresh('resume')
            }
        }
        const offFocus = focusManager.subscribe(onChange)
        const offOnline = onlineManager.subscribe(onChange)
        return () => {
            offFocus()
            offOnline()
            clearTimeout(followUp.current)
            followUp.current = undefined
        }
    }, [refresh, userId, username])

    return refresh
}
