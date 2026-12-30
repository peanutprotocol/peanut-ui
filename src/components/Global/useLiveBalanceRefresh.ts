import { focusManager, onlineManager, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { TRANSACTIONS } from '@/constants/query.consts'
import { RAIN_CARD_OVERVIEW_QUERY_KEY } from '@/hooks/useRainCardOverview'
import type { RainCardOverview } from '@/services/rain'

// The activity notification can beat the wallet read or the card posting.
// Share one follow-up across a burst, then fall back to the usual 30s check.
const CHECK_AGAIN_MS = 1800
const join = { cancelRefetch: false }

export function useLiveBalanceRefresh(userId: string | undefined) {
    const client = useQueryClient()
    const followUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

    const readBalance = useCallback(
        (cardChanged = false) => {
            const cardKey = [RAIN_CARD_OVERVIEW_QUERY_KEY, userId]
            const card = client.getQueryData<RainCardOverview>(cardKey)
            // Start both reads together. useWallet keeps the previous total while they settle.
            return Promise.all([
                client.invalidateQueries({ queryKey: ['balance'] }, join),
                (cardChanged || card?.status?.hasApplication) && client.invalidateQueries({ queryKey: cardKey }, join),
            ])
        },
        [client, userId]
    )

    const changed = useCallback(
        (cardChanged = false) => {
            if (!userId) return
            const first = readBalance(cardChanged)
            clearTimeout(followUp.current)
            const timer = setTimeout(async () => {
                // Joining a slow first read must not swallow the second one.
                await first
                if (followUp.current !== timer) return
                followUp.current = undefined
                void readBalance(cardChanged)
                void client.invalidateQueries({ queryKey: [TRANSACTIONS, 'latest'] }, join)
            }, CHECK_AGAIN_MS)
            followUp.current = timer
        },
        [client, readBalance, userId]
    )

    // A brief absence can miss a push while both queries are still considered fresh.
    const catchUp = useCallback(() => {
        if (!userId) return
        void readBalance()
        void client.invalidateQueries({ queryKey: [TRANSACTIONS] }, join)
    }, [client, readBalance, userId])

    useEffect(() => {
        if (!userId) return
        // The native app already forwards appStateChange to the same focus manager.
        const ready = () => focusManager.isFocused() && onlineManager.isOnline()
        let active = ready()
        const onChange = () => {
            const previous = active
            active = ready()
            if (!previous && active) catchUp()
        }
        const offFocus = focusManager.subscribe(onChange)
        const offOnline = onlineManager.subscribe(onChange)
        return () => {
            offFocus()
            offOnline()
            clearTimeout(followUp.current)
            followUp.current = undefined
        }
    }, [catchUp, userId])

    return { changed, catchUp }
}
