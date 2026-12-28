'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { openCardOrder, readCardOrderProgress, type CardOrder, type CardOrderProgress } from '@/services/kyc-card-step'

// the provider answers 360 reads a minute for all of Peanut together
const PROGRESS_POLL_MS = 5_000
/** How often the page is asked for again while there is none, or its quote is over; the API allows 10 a minute. */
const REOPEN_EVERY_MS = 15_000

type CheckoutPage = { provider: string; checkoutUrl: string }

/** What the card screen shows. One state at a time; `arriving` = paid, the money is on its way to the balance. */
export type CardOrderView =
    | { phase: 'opening' }
    | { phase: 'loadFailed' }
    | { phase: 'unavailable' }
    /** `charging`: the card is being charged, and the bank may ask its own question in the page */
    | ({ phase: 'checkout'; declined: boolean; charging: boolean } & CheckoutPage)
    | { phase: 'processing' }
    | { phase: 'arriving' }
    | { phase: 'failed' }
    | { phase: 'unknown' }

/** The progress that needs the provider's page, and so the POST that returns it. The rest shows from the GET alone. */
const NEEDS_PAGE: readonly CardOrderProgress[] = ['waiting', 'declined', 'expired', 'paying']

/** The newest progress, except that an order that ended stays ended: an older read must not ask for a second payment. */
function progressOf(order: CardOrder | null | undefined, latest: CardOrderProgress | null | undefined) {
    if (order?.progress === 'delivered' || order?.progress === 'failed') return order.progress
    return latest ?? order?.progress
}

/**
 * Pure: what the API said decides the screen. `order` is the POST's answer (undefined before it, null = refused),
 * `latest` the last read (undefined before it, null = the order may not be paid), `page` the last page the API gave.
 * A payment that may be under way never ends in `unavailable`, which offers crypto and so a second payment.
 */
export function cardOrderView(
    order: CardOrder | null | undefined,
    loadFailed: boolean,
    latest: CardOrderProgress | null | undefined,
    page: CheckoutPage | null
): CardOrderView {
    const progress = progressOf(order, latest)
    if (progress === 'delivered') return { phase: 'arriving' }
    if (progress === 'processing' || progress === 'failed' || progress === 'unknown') return { phase: progress }

    const charging = progress === 'paying'
    // the page stays while the card is charged and while a quote is renewed: the bank's question and a form half
    // filled in must survive that
    const checkout: CardOrderView | null = page
        ? { phase: 'checkout', ...page, declined: progress === 'declined', charging }
        : null
    if (charging && checkout) return checkout
    if (order === undefined && !loadFailed) return { phase: 'opening' }
    if (charging) return { phase: 'processing' }
    if (order === undefined) return { phase: 'loadFailed' }
    if (order === null || latest === null) return { phase: 'unavailable' }
    // without a page another request of this person is renewing the order, and the next try brings it
    return checkout ?? { phase: 'opening' }
}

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
    const [pageNeeded, setPageNeeded] = useState(false)
    const [page, setPage] = useState<CheckoutPage | null>(null)
    // POST in a query on purpose: the API answers the same order to every call, so a repeat opens nothing new
    const opened = useQuery({
        queryKey: ['kyc-gate-card-order'],
        queryFn: openCardOrder,
        enabled: chosen || pageNeeded,
        staleTime: Infinity,
        gcTime: 0,
        retry: false,
    })
    const order = opened.data
    if (order?.checkoutUrl && order.checkoutUrl !== page?.checkoutUrl)
        setPage({ provider: order.provider, checkoutUrl: order.checkoutUrl })

    const isFollowed = (latest: CardOrderProgress | null | undefined) => {
        const { phase } = cardOrderView(order, false, latest, page)
        if (phase === 'opening') return !!order
        return phase === 'checkout' || phase === 'processing' || phase === 'unknown'
    }
    const progress = useQuery({
        queryKey: ['kyc-gate-card-order-progress'],
        queryFn: readCardOrderProgress,
        enabled: !chosen || order !== undefined,
        gcTime: 0,
        retry: false,
        // a failed read keeps the last known progress and tries again
        refetchInterval: (query) => (isFollowed(query.state.data) ? PROGRESS_POLL_MS : false),
    })
    const { data: latest, dataUpdatedAt: readAt } = progress

    const noOrder = useRef(onNoOrder)
    const arriving = useRef(onArriving)
    useEffect(() => {
        noOrder.current = onNoOrder
        arriving.current = onArriving
    })
    const looking = !chosen && !pageNeeded
    useEffect(() => {
        if (!looking || latest === undefined) return
        if (latest === null) noOrder.current()
        else if (NEEDS_PAGE.includes(latest)) setPageNeeded(true)
    }, [looking, latest])

    const awaited = looking ? progress : opened
    const view = cardOrderView(order, awaited.isError && !awaited.isFetching, latest, page)

    // The API renews the same order, so the page keeps its address and what was typed. Every read may try again,
    // since a renewal can fail or be under way in another tab.
    const { refetch: reopen } = opened
    const reopenedAt = useRef(0)
    const current = progressOf(order, latest)
    const reopens = !!order && !!current && (current === 'expired' || (!page && NEEDS_PAGE.includes(current)))
    useEffect(() => {
        if (!reopens || Date.now() - reopenedAt.current < REOPEN_EVERY_MS) return
        reopenedAt.current = Date.now()
        void reopen()
    }, [reopens, readAt, reopen])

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

    return { view, retry: () => void awaited.refetch() }
}
