'use client'

import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { openCardOrder, readCardOrderProgress, type CardOrderProgress } from '@/services/kyc-card-step'
import {
    type CardDecision,
    type CheckoutPage,
    decide,
    type FrameState,
    hear,
    type Heard,
    NOTHING_HEARD,
} from './cardOrderDecision'

// the provider answers 360 reads a minute for all of Peanut together
const POLL_MS = 5_000
/** The API allows 10 a minute. */
const POST_MS = 15_000
/** After this long on one screen, `decide` may offer support. */
const LONG_MS = 60_000

type HeardFrom = { get: Heard; post: Heard; page: CheckoutPage | null }
type Answer = {
    from: 'get' | 'post'
    asked: number
    progress: CardOrderProgress | null | 'no-answer'
    page?: CheckoutPage
}

const listen = (before: HeardFrom, answer: Answer | 'retry'): HeardFrom => {
    if (answer === 'retry')
        return { ...before, get: { ...before.get, failed: false }, post: { ...before.post, failed: false } }
    const { from, asked, progress, page } = answer
    return { ...before, [from]: hear(before[from], asked, progress), page: page ?? before.page }
}

/**
 * While `active`, runs `ask` now and then `everyMs` after the last answer: never two at once, because a new account
 * read cancels a slow one. Hidden pages wait. The returned function asks without waiting for the turn.
 */
function useRepeated(active: boolean, everyMs: number, ask: () => Promise<unknown>): () => void {
    const latest = useRef(ask)
    useEffect(() => {
        latest.current = ask
    })
    const askedAt = useRef(-Infinity)
    const asking = useRef(false)
    const [turn, askNow] = useReducer((n: number) => n + 1, 0)
    useEffect(() => {
        if (!active) return
        let timer: ReturnType<typeof setTimeout> | undefined
        let live = true
        const run = async () => {
            if (!asking.current && !document.hidden) {
                asking.current = true
                askedAt.current = Date.now()
                await latest.current().catch(() => null)
                asking.current = false
            }
            if (live) timer = setTimeout(run, everyMs)
        }
        // switched off and on again within its time: the rest of that time is waited out
        const wait = Math.max(0, askedAt.current + everyMs - Date.now())
        if (wait) timer = setTimeout(run, wait)
        else void run()
        return () => {
            live = false
            clearTimeout(timer)
        }
    }, [active, everyMs, turn])
    return useCallback(() => {
        askedAt.current = -Infinity
        askNow()
    }, [])
}

/**
 * Asks the API about the person's card order and acts on what cardOrderDecision.ts makes of it. `chosen` = they
 * tapped Pay by card. Only then may the POST open an order, which shares their email, wallet address and IP with the
 * provider; without it, it runs only for an order that the read has found.
 */
export function useKycGateCardOrder({
    chosen,
    onNoOrder,
    onArriving,
}: {
    chosen: boolean
    onNoOrder: () => void
    /** refreshes /users/me: only that opens the gate */
    onArriving: () => Promise<unknown>
}): { decision: CardDecision; page: CheckoutPage | null; retry: () => void; setFrame: (state: FrameState) => void } {
    const [{ get, post, page }, tell] = useReducer(listen, { get: NOTHING_HEARD, post: NOTHING_HEARD, page: null })
    const [frame, setFrame] = useState<FrameState>('none')
    const [longScreen, setLongScreen] = useState<string | null>(null)

    const facts = { chosen, get, post, page, frame }
    const { screen } = decide({ ...facts, long: false })
    const decision = decide({ ...facts, long: longScreen === screen })

    const questions = useRef(0)
    const retryGet = useRepeated(decision.poll, POLL_MS, async () => {
        const asked = ++questions.current
        const progress = await readCardOrderProgress().catch(() => 'no-answer' as const)
        tell({ from: 'get', asked, progress })
    })
    const retryPost = useRepeated(decision.post, POST_MS, async () => {
        const asked = ++questions.current
        const order = await openCardOrder().catch(() => 'no-answer' as const)
        if (order === null || order === 'no-answer') return tell({ from: 'post', asked, progress: order })
        const { provider, progress, checkoutUrl } = order
        tell({ from: 'post', asked, progress, page: checkoutUrl ? { provider, checkoutUrl } : undefined })
    })
    useRepeated(decision.refreshAccount, POLL_MS, onArriving)

    useEffect(() => {
        const timer = setTimeout(() => setLongScreen(screen), LONG_MS)
        return () => {
            clearTimeout(timer)
            setLongScreen(null)
        }
    }, [screen])

    const noOrder = useRef(onNoOrder)
    useEffect(() => {
        noOrder.current = onNoOrder
    })
    useEffect(() => {
        if (screen === 'noOrder') noOrder.current()
    }, [screen])

    const state = decision.declined ? 'declined' : screen
    useEffect(() => {
        if (state !== 'opening' && state !== 'noOrder') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state })
    }, [state])

    const retry = () => {
        tell('retry')
        retryGet()
        retryPost()
    }
    return { decision, page, retry, setFrame }
}
