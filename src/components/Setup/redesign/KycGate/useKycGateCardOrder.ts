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
    nextQuestion,
    NOTHING_HEARD,
} from './cardOrderDecision'

/** A question without an answer by then counts as unanswered, and the next one is asked. */
const ANSWER_MS = 12_000
const ACCOUNT_EVERY_MS = 5_000
/** After this long on one screen, `decide` may offer support. */
const LONG_MS = 60_000

type HeardSoFar = { get: Heard; post: Heard; page: CheckoutPage | null }
type Answer = { progress: CardOrderProgress | null | 'no-answer'; page?: CheckoutPage }

const QUESTIONS: Record<'get' | 'post', (stop: AbortSignal) => Promise<Answer>> = {
    get: async (stop) => ({ progress: await readCardOrderProgress(stop) }),
    post: async (stop) => {
        const order = await openCardOrder(stop)
        if (!order) return { progress: null }
        const { provider, progress, checkoutUrl } = order
        return { progress, page: checkoutUrl ? { provider, checkoutUrl } : undefined }
    },
}

let questionsAsked = 0
let lastQuestion: Promise<unknown> = Promise.resolve()
/**
 * The one place that asks about the card order: each question waits for the end of the one before it. Here and not in
 * the hook, so it also holds when the screen is left and opened again while a question runs. Null when it is no
 * longer `wanted` at its turn.
 *
 * After ANSWER_MS the request is stopped, which also stops the fetch layer's own second attempt at a read, and counts
 * as unanswered. The API may still have done what it was asked; the next read finds that.
 */
function askInTurn(question: 'get' | 'post', wanted: () => boolean): Promise<({ asked: number } & Answer) | null> {
    const answer = lastQuestion.then(async () => {
        if (!wanted()) return null
        const asked = ++questionsAsked
        const request = new AbortController()
        let limit: ReturnType<typeof setTimeout> | undefined
        const tooLate = new Promise<Answer>((resolve) => {
            limit = setTimeout(() => {
                request.abort()
                resolve({ progress: 'no-answer' })
            }, ANSWER_MS)
        })
        const answered = QUESTIONS[question](request.signal).catch((): Answer => ({ progress: 'no-answer' }))
        const first = await Promise.race([answered, tooLate])
        clearTimeout(limit)
        return { asked, ...first }
    })
    lastQuestion = answer
    return answer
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
    // Also in a ref: the next question is picked right after an answer, before React renders it.
    const heard = useRef<HeardSoFar>({ get: NOTHING_HEARD, post: NOTHING_HEARD, page: null })
    const [{ get, post, page }, showHeard] = useState(heard.current)
    const tell = useCallback((now: HeardSoFar) => {
        heard.current = now
        showHeard(now)
    }, [])
    const [frame, setFrame] = useState<FrameState>('none')
    const [longScreen, setLongScreen] = useState<string | null>(null)

    const facts = { chosen, get, post, page, frame }
    const { screen } = decide({ ...facts, long: false })
    const decision = decide({ ...facts, long: longScreen === screen })

    const times = useRef({ gotAt: -Infinity, postedAt: -Infinity })
    const [retries, askNow] = useReducer((n: number) => n + 1, 0)
    const asks = decision.poll || decision.post
    useEffect(() => {
        if (!asks) return
        let live = true
        let timer: ReturnType<typeof setTimeout> | undefined
        const next = () => nextQuestion(decide({ chosen, ...heard.current, frame: 'none', long: false }), times.current)
        const turn = async () => {
            const question = next()
            const wait = question ? question.at - Date.now() : Infinity
            if (!question || wait > 0 || document.hidden) {
                // looked at again within a second, for a page that comes back into view
                timer = setTimeout(turn, Math.min(Math.max(wait, 1), 1_000))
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
                tell({
                    ...heard.current,
                    [ask]: hear(heard.current[ask], answer.asked, answer.progress),
                    page: answer.page ?? heard.current.page,
                })
            }
            if (live) void turn()
        }
        void turn()
        return () => {
            live = false
            clearTimeout(timer)
        }
    }, [asks, chosen, retries, tell])

    const retry = () => {
        times.current = { gotAt: -Infinity, postedAt: -Infinity }
        const { get, post, page } = heard.current
        // back to the loader; but with a page on screen the doubt stays until an answer, because it holds back crypto
        if (!page) tell({ get: { ...get, unansweredAsked: 0 }, post: { ...post, unansweredAsked: 0 }, page })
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

    return { decision, page, retry, setFrame }
}
