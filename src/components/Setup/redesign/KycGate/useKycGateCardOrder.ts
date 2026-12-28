'use client'

import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { openCardOrder, readCardOrderProgress, type CardOrder, type CardOrderProgress } from '@/services/kyc-card-step'

// the provider answers 360 reads a minute for all of Peanut together
const PROGRESS_POLL_MS = 5_000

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
    const progress = latest ?? order.progress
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
 * Opens the card order when the screen opens and follows it until it is final. Once the provider reports the delivery,
 * `onArriving` runs until the parent unmounts the screen: only GET /users/me says that the gate is open.
 */
export function useKycGateCardOrder(onArriving: () => void): { view: CardOrderView; retry: () => void } {
    // POST in a query on purpose: the API answers the same order to every call, so a repeat opens nothing new
    const opened = useQuery({
        queryKey: ['kyc-gate-card-order'],
        queryFn: openCardOrder,
        staleTime: Infinity,
        gcTime: 0,
        retry: false,
    })
    const phaseBefore = cardOrderView(opened.data, opened.isError, undefined).phase
    const progress = useQuery({
        queryKey: ['kyc-gate-card-order-progress'],
        queryFn: readCardOrderProgress,
        enabled: isMoving(phaseBefore),
        gcTime: 0,
        retry: false,
        // a failed read keeps the last known progress and tries again
        refetchInterval: (query) =>
            isMoving(cardOrderView(opened.data, false, query.state.data).phase) ? PROGRESS_POLL_MS : false,
    })
    const view = cardOrderView(opened.data, opened.isError && !opened.isFetching, progress.data)

    // once per expiry: the API renews the same order, so the page keeps its address and what was typed
    const { refetch: reopen } = opened
    const expired = progress.data === 'expired'
    useEffect(() => {
        if (expired) void reopen()
    }, [expired, reopen])

    const shownPhase = view.phase === 'checkout' && view.declined ? 'declined' : view.phase
    useEffect(() => {
        if (shownPhase !== 'opening') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state: shownPhase })
    }, [shownPhase])

    const arriving = useRef(onArriving)
    useEffect(() => {
        arriving.current = onArriving
    })
    useEffect(() => {
        if (view.phase !== 'arriving') return
        arriving.current()
        const timer = setInterval(() => arriving.current(), PROGRESS_POLL_MS)
        return () => clearInterval(timer)
    }, [view.phase])

    return { view, retry: () => void opened.refetch() }
}
