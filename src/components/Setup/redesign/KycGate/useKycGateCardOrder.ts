'use client'

import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { askInTurn, type CardAnswer } from './askCardOrder'
import {
    afterTap,
    type CardDecision,
    type CheckoutPage,
    decide,
    type FrameState,
    hear,
    type Heard,
    nextQuestion,
    NOTHING_HEARD,
} from './cardOrderDecision'

const ACCOUNT_EVERY_MS = 5_000
/** After this long on one screen, `decide` may offer support. */
const LONG_MS = 60_000

export type CardTap = 'crypto' | 'reload'
type HeardSoFar = { get: Heard; post: Heard; page: CheckoutPage | null }
const fold = (before: HeardSoFar, from: 'get' | 'post', { asked, progress, page }: { asked: number } & CardAnswer) => ({
    ...before,
    [from]: hear(before[from], asked, progress),
    page: page ?? before.page,
})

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
}): {
    decision: CardDecision
    page: CheckoutPage | null
    retry: () => void
    setFrame: (state: FrameState) => void
    /** runs `goOn` when a new read allows it (rule 5 in cardOrderDecision.ts) */
    goOnAfterRead: (tap: CardTap, goOn: () => void) => void
    /** the tap that waits for its read */
    waitingTap: CardTap | null
} {
    // Also in a ref: the next question is picked right after an answer, before React renders it.
    const heard = useRef<HeardSoFar>({ get: NOTHING_HEARD, post: NOTHING_HEARD, page: null })
    const [{ get, post, page }, showHeard] = useState(heard.current)
    const tell = useCallback((now: HeardSoFar) => {
        heard.current = now
        showHeard(now)
    }, [])
    const [tapUnansweredAsked, setTapUnansweredAsked] = useState(0)
    const [frame, showFrame] = useState<FrameState>('none')
    const frameNow = useRef(frame)
    const setFrame = useCallback((state: FrameState) => {
        frameNow.current = state
        showFrame(state)
    }, [])
    const [longScreen, setLongScreen] = useState<string | null>(null)

    const facts = { chosen, get, post, page, frame, tapUnansweredAsked }
    const { screen } = decide({ ...facts, long: false })
    const decision = decide({ ...facts, long: longScreen === screen })

    const times = useRef({ gotAt: -Infinity, postedAt: -Infinity })
    const [retries, askNow] = useReducer((n: number) => n + 1, 0)
    const asks = decision.poll || decision.post
    useEffect(() => {
        if (!asks) return
        let live = true
        let timer: ReturnType<typeof setTimeout> | undefined
        const next = () => {
            const facts = { chosen, ...heard.current, frame: 'none' as const, long: false, tapUnansweredAsked: 0 }
            return nextQuestion(decide(facts), times.current)
        }
        const turn = async () => {
            const question = next()
            const wait = question ? question.at - Date.now() : Infinity
            if (!question || wait > 0 || document.hidden) {
                // looked at again within a second, for a page that comes back into view
                timer = setTimeout(turn, wait > 0 ? Math.min(wait, 1_000) : 1_000)
                return
            }
            const { ask } = question
            const answer = await askInTurn(ask, () => {
                if (!live || next()?.ask !== ask) return false
                if (ask === 'post') times.current.postedAt = Date.now()
                return true
            })
            if (answer) {
                if (ask === 'get') times.current.gotAt = Date.now()
                tell(fold(heard.current, ask, answer))
            }
            if (live) void turn()
        }
        void turn()
        return () => {
            live = false
            clearTimeout(timer)
        }
    }, [asks, chosen, retries, tell])

    const [waitingTap, setWaitingTap] = useState<CardTap | null>(null)
    const lastTap = useRef<{ tap: CardTap; goOn: () => void } | null>(null)
    const mounted = useRef(false)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])
    const goOnAfterRead = async (tap: CardTap, goOn: () => void) => {
        if (screen === 'failed') return goOn()
        if (waitingTap) return
        lastTap.current = { tap, goOn }
        setWaitingTap(tap)
        const answer = await askInTurn('get', () => mounted.current)
        // they left the screen while it was asked
        if (!answer || !mounted.current) return
        times.current.gotAt = Date.now()
        const now = fold(heard.current, 'get', answer)
        const next = afterTap(now.get, now.post)
        setWaitingTap(null)
        setTapUnansweredAsked(next === 'stay' ? answer.asked : 0)
        // the screen is left, or the page loads anew: what else the answer asks for (a new quote) can wait for the next read
        // a page that loaded in the meantime ends the tap: they can pay in it now
        if (next === 'goOn' && frameNow.current !== 'loaded') goOn()
        else tell(now)
    }

    const retry = () => {
        if (decision.screen !== 'loadFailed' && lastTap.current)
            return void goOnAfterRead(lastTap.current.tap, lastTap.current.goOn)
        times.current = { gotAt: -Infinity, postedAt: -Infinity }
        const { get, post, page } = heard.current
        tell({ get: { ...get, unansweredAsked: 0 }, post: { ...post, unansweredAsked: 0 }, page })
        askNow()
    }

    const callbacks = useRef({ onNoOrder, onArriving })
    useEffect(() => {
        callbacks.current = { onNoOrder, onArriving }
    })
    useEffect(() => {
        if (screen === 'noOrder') callbacks.current.onNoOrder()
    }, [screen])
    useEffect(() => {
        if (!decision.refreshAccount) return
        let live = true
        let timer: ReturnType<typeof setTimeout> | undefined
        // each read waits for the one before it, because a new read cancels a slow one
        const refresh = async () => {
            if (!document.hidden) await callbacks.current.onArriving().catch(() => null)
            if (live) timer = setTimeout(refresh, ACCOUNT_EVERY_MS)
        }
        void refresh()
        return () => {
            live = false
            clearTimeout(timer)
        }
    }, [decision.refreshAccount])

    useEffect(() => {
        const timer = setTimeout(() => setLongScreen(screen), LONG_MS)
        return () => {
            clearTimeout(timer)
            setLongScreen(null)
        }
    }, [screen])

    const state = decision.declined ? 'declined' : screen
    useEffect(() => {
        if (state !== 'opening' && state !== 'noOrder') posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CARD_STATE, { state })
    }, [state])

    return {
        decision,
        page,
        retry,
        setFrame,
        goOnAfterRead: (tap, goOn) => void goOnAfterRead(tap, goOn),
        waitingTap,
    }
}
