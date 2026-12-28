import { openCardOrder, readCardOrderProgress, type CardOrderProgress } from '@/services/kyc-card-step'
import type { CheckoutPage } from './cardOrderDecision'

/** A question without an answer by then counts as unanswered, and the next one is asked. */
const ANSWER_MS = 12_000

export type CardAnswer = { progress: CardOrderProgress | null | 'no-answer'; page?: CheckoutPage }

const QUESTIONS: Record<'get' | 'post', (stop: AbortSignal) => Promise<CardAnswer>> = {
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
 * The one place that asks about the card order: each question waits for the end of the one before it. One queue for
 * the card screen and the gate, which also holds when a screen is left and opened again while a question runs. Null
 * when it is no longer `wanted` at its turn.
 *
 * After ANSWER_MS the request is stopped, which also stops the fetch layer's own second attempt at a read, and counts
 * as unanswered. The API may still have done what it was asked; the next read finds that.
 */
export function askInTurn(
    question: 'get' | 'post',
    wanted: () => boolean
): Promise<({ asked: number } & CardAnswer) | null> {
    const answer = lastQuestion.then(async () => {
        if (!wanted()) return null
        const asked = ++questionsAsked
        const request = new AbortController()
        let limit: ReturnType<typeof setTimeout> | undefined
        const tooLate = new Promise<CardAnswer>((resolve) => {
            limit = setTimeout(() => {
                request.abort()
                resolve({ progress: 'no-answer' })
            }, ANSWER_MS)
        })
        const answered = QUESTIONS[question](request.signal).catch((): CardAnswer => ({ progress: 'no-answer' }))
        const first = await Promise.race([answered, tooLate])
        clearTimeout(limit)
        return { asked, ...first }
    })
    lastQuestion = answer
    return answer
}
