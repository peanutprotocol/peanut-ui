'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { openCardOrder, readCardOrderProgress, type CardOrder, type CardOrderProgress } from '@/services/kyc-card-step'

// the provider answers 360 reads a minute for all of Peanut together
const PROGRESS_POLL_MS = 5_000
/** How often an expired order is renewed again when the last try failed; the API allows 10 a minute. */
const RENEW_EVERY_MS = 15_000

/** What the card screen shows. One state at a time; `arriving` = paid, the money is on its way to the balance. */
export type CardOrderView =
    | { phase: 'opening' }
    | { phase: 'loadFailed' }
    | { phase: 'unavailable' }
    | { phase: 'checkout'; provider: string; checkoutUrl: string; declined: boolean }
    | { phase: 'processing' }
    | { phase: 'arriving' }
    | { phase: 'failed' }
    | { phase: 'unknown' }

/** Pure: the opened order and the latest progress read (undefined before the first one) decide the screen. */
export function cardOrderView(
    order: CardOrder | null | undefined,
    openFailed: boolean,
    latest: CardOrderProgress | null | undefined
): CardOrderView {
    if (order === undefined) return { phase: openFailed ? 'loadFailed' : 'opening' }
    if (order === null || latest === null) return { phase: 'unavailable' }
    // an order that ended stays ended: an older read must not send a person who has paid to pay again
    const ended = order.progress === 'delivered' || order.progress === 'failed'
    const progress = ended ? order.progress : (latest ?? order.progress)
    if (progress === 'delivered') return { phase: 'arriving' }
    if (progress === 'processing' || progress === 'failed' || progress === 'unknown') return { phase: progress }
    // the page also stays while the card is being charged (the bank's own question shows in it) and while an expired
    // quote is renewed (a form half filled in must survive that)
    if (!order.checkoutUrl) return { phase: 'unavailable' }
    return {
        phase: 'checkout',
        provider: order.provider,
        checkoutUrl: order.checkoutUrl,
        declined: progress === 'declined',
    }
}

const isMoving = (phase: CardOrderView['phase']) =>
    phase === 'checkout' || phase === 'processing' || phase === 'unknown'

/**
 * Follows the person's card order until it is final. `chosen` = they tapped Pay by card, which opens an order and
 * shares their email, wallet address and IP with the provider. Without it (a direct link, a reload) the order they
 * already have is looked up, and `onNoOrder` runs when there is none.
 *
 * Once the provider reports the delivery, `onArriving` runs until the parent unmounts the screen: only GET /users/me
 * says that the gate is open. Each run waits for the one before it, because a new read cancels a slow one.
 */
export function useKycGateCardOrder({
    chosen,
    onNoOrder,
    onArriving,
}: {
    chosen: boolean
    onNoOrder: () => void
    onArriving: () => Promise<unknown>
}): { view: CardOrderView; retry: () => void } {
    const [found, setFound] = useState(false)
    // POST in a query on purpose: the API answers the same order to every call, so a repeat opens nothing new
    const opened = useQuery({
        queryKey: ['kyc-gate-card-order'],
        queryFn: openCardOrder,
        enabled: chosen || found,
        staleTime: Infinity,
        gcTime: 0,
        retry: false,
    })
    const order = opened.data
    const looking = !chosen && !found
    const progress = useQuery({
        queryKey: ['kyc-gate-card-order-progress'],
        queryFn: readCardOrderProgress,
        enabled: looking || isMoving(cardOrderView(order, false, undefined).phase),
        gcTime: 0,
        retry: false,
        // a failed read keeps the last known progress and tries again
        refetchInterval: (query) =>
            isMoving(cardOrderView(order, false, query.state.data).phase) ? PROGRESS_POLL_MS : false,
    })
    const { data: latest, dataUpdatedAt: readAt } = progress

    const noOrder = useRef(onNoOrder)
    const arriving = useRef(onArriving)
    useEffect(() => {
        noOrder.current = onNoOrder
        arriving.current = onArriving
    })
    useEffect(() => {
        if (!looking || latest === undefined) return
        if (latest === null) noOrder.current()
        else setFound(true)
    }, [looking, latest])

    const failed = looking ? progress : opened
    const view = cardOrderView(order, failed.isError && !failed.isFetching, latest)

    // The API renews the same order, so the page keeps its address and what was typed. Every read that still says
    // `expired` may try again, since a renewal can fail.
    const { refetch: reopen } = opened
    const renewedAt = useRef(0)
    const expired = view.phase === 'checkout' && latest === 'expired'
    useEffect(() => {
        if (!expired || Date.now() - renewedAt.current < RENEW_EVERY_MS) return
        renewedAt.current = Date.now()
        void reopen()
    }, [expired, readAt, reopen])

    const shownPhase = view.phase === 'checkout' && view.declined ? 'declined' : view.phase
    useEffect(() => {
        if (shownPhase !== 'opening') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state: shownPhase })
    }, [shownPhase])

    useEffect(() => {
        if (view.phase !== 'arriving') return
        let timer: ReturnType<typeof setTimeout> | undefined
        let live = true
        const refresh = async () => {
            await arriving.current()
            if (live) timer = setTimeout(refresh, PROGRESS_POLL_MS)
        }
        void refresh()
        return () => {
            live = false
            clearTimeout(timer)
        }
    }, [view.phase])

    return { view, retry: () => void failed.refetch() }
}
