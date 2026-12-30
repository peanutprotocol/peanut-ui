import { focusManager, onlineManager, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { TRANSACTIONS } from '@/constants/query.consts'
import { RAIN_CARD_OVERVIEW_QUERY_KEY } from '@/hooks/useRainCardOverview'
import { setBalanceRecheck } from '@/hooks/wallet/useBalanceRecheck'
import { getWebSocketInstance } from '@/services/websocket'
import type { RainCardOverview } from '@/services/rain'

// A payment notice can beat the wallet read or the card posting. Share one
// follow-up across a burst, then fall back to the usual 30s balance check.
const CHECK_AGAIN_MS = 1800
const join = { cancelRefetch: false }
const wallet = { queryKey: ['balance'] }
const recent = { queryKey: [TRANSACTIONS, 'latest'] }
const feed = { queryKey: [TRANSACTIONS, 'infinite'] }

export function useLiveBalanceRefresh(userId: string | undefined, username: string | undefined) {
    const client = useQueryClient()
    const followUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    const pendingFeed = useRef<Promise<void> | undefined>(undefined)
    const needsPair = useRef(false)
    const refresh = useCallback(
        (reason: 'payment' | 'card' | 'reconnect' | 'resume', history?: Promise<void>) => {
            if (!userId) return
            const card = { queryKey: [RAIN_CARD_OVERVIEW_QUERY_KEY, userId] }
            const cardInFlight = client.isFetching(card) > 0
            const walletInFlight = client.isFetching(wallet) > 0
            const feedInFlight = !history && client.isFetching(feed) > 0
            const shouldReadCard = () => {
                const overview = client.getQueryData<RainCardOverview>(card.queryKey)
                return (
                    reason === 'card' ||
                    reason === 'reconnect' ||
                    overview?.status?.hasApplication ||
                    client.getQueryState(card.queryKey)?.status === 'error'
                )
            }
            // A spend can share the old read. Let it finish, but withhold the
            // combined display and cache until both sources answer a fresh read.
            if (cardInFlight || (walletInFlight && shouldReadCard())) {
                needsPair.current = true
                setBalanceRecheck(userId, true)
            }
            const checkAgain =
                reason === 'payment' ||
                reason === 'card' ||
                needsPair.current ||
                walletInFlight ||
                feedInFlight ||
                client.isFetching(recent)
            const readBalance = () => {
                const readCard = needsPair.current || shouldReadCard()
                return Promise.all([
                    client.invalidateQueries(wallet, join),
                    readCard && client.invalidateQueries(card, join),
                ])
            }
            const first = readBalance()
            const activity = history ?? client.invalidateQueries({ queryKey: [TRANSACTIONS] }, join)
            // A typed row merges into Activity. A card or return notice
            // carries no row and needs another page read if it joined an old one.
            if (feedInFlight) pendingFeed.current = activity
            if (!checkAgain) return

            clearTimeout(followUp.current)
            const timer = setTimeout(() => {
                // A slow Activity response must not hold up a balance correction,
                // and neither follow-up may outlive its session or a newer notice.
                void first.then(async () => {
                    if (followUp.current !== timer) return
                    await readBalance()
                    // TanStack resolves invalidations for paused reads too.
                    // A return to the foreground or network starts a new check.
                    if (followUp.current !== timer || !onlineManager.isOnline()) return
                    needsPair.current = false
                    setBalanceRecheck(userId, false)
                })
                void pendingFeed.current?.then(() => {
                    if (followUp.current !== timer) return
                    pendingFeed.current = undefined
                    void client.invalidateQueries(feed, join)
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
            pendingFeed.current = undefined
            needsPair.current = false
            setBalanceRecheck(userId, false)
        }
    }, [refresh, userId, username])

    return refresh
}
