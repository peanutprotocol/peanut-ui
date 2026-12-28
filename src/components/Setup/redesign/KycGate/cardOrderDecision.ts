import type { CardOrderProgress } from '@/services/kyc-card-step'

/**
 * What the card screen does, decided in one place from what the API said. Pure: the hook (useKycGateCardOrder) asks
 * what `nextQuestion` says, tells `hear`, and shows what `decide` makes of it. The rules:
 *
 * 1. An order that ended (`delivered`, `failed`) stays ended, whatever else is heard. `delivered` beats `failed`: the
 *    wrong one of the two would ask for a second payment.
 * 2. Otherwise the answer that was asked for last wins. One question is asked at a time, so no two answers overlap.
 * 3. While the last known progress may still take money (`paying`, `processing`, `unknown`), reading never stops and
 *    crypto is never offered: it would be a second payment. A refusal or an error does not change that.
 * 4. Every state before the end has a way forward: something that runs by itself, or something to tap.
 * 5. A tap that could lead to a second payment (Add crypto, here and on the gate, and a reload of the page) never acts
 *    on an old answer. It waits for a read asked after the tap, and `afterTap` acts on that. Only an order that failed
 *    needs no read. Accepted limit: a payment that starts after that read is missed.
 */

export type CheckoutPage = { provider: string; checkoutUrl: string }

/** What one endpoint has said so far. `asked` numbers count the questions, over both endpoints; 0 = never. */
export type Heard = {
    progress: CardOrderProgress | null
    progressAsked: number
    /** 409: no order, or one that may not be paid */
    refusedAsked: number
    /** no answer in time, or an error: what it did is not known, so it changes nothing that was known */
    unansweredAsked: number
}
export const NOTHING_HEARD: Heard = { progress: null, progressAsked: 0, refusedAsked: 0, unansweredAsked: 0 }

const lastAnswer = ({ progressAsked, refusedAsked }: Heard) => Math.max(progressAsked, refusedAsked)
/** The last question to this endpoint has no answer. */
const isUnanswered = (heard: Heard) => heard.unansweredAsked > lastAnswer(heard)

/** Folds one answer in. Null = refused. */
export function hear(before: Heard, asked: number, answer: CardOrderProgress | null | 'no-answer'): Heard {
    if (answer === 'no-answer') return { ...before, unansweredAsked: asked }
    if (answer === null) return { ...before, refusedAsked: asked }
    if (before.progress === 'delivered' || (before.progress === 'failed' && answer !== 'delivered'))
        return { ...before, progressAsked: asked }
    return { ...before, progress: answer, progressAsked: asked }
}

/** The frame with the provider's page. `none` = not on screen, also where the page opens in a browser instead. */
export type FrameState = 'none' | 'loading' | 'slow' | 'loaded'

export type CardFacts = {
    /** they tapped Pay by card on this visit; else a direct link or a reload, which only looks up an order */
    chosen: boolean
    /** the reads of the order, which open nothing */
    get: Heard
    /** the calls that open or renew the order and bring its page */
    post: Heard
    /** the last page the API gave */
    page: CheckoutPage | null
    frame: FrameState
    /** this screen has been up for a minute */
    long: boolean
    /** the read of the last tap under rule 5, when it got no answer; 0 = none */
    tapUnansweredAsked: number
}

export type CardScreen =
    /** a direct link without an order: back to the gate */
    | 'noOrder'
    | 'opening'
    | 'loadFailed'
    | 'unavailable'
    | 'checkout'
    | 'processing'
    /** paid, the money is on its way to the balance */
    | 'arriving'
    | 'failed'
    | 'unknown'

export type CardDecision = {
    screen: CardScreen
    declined: boolean
    /** keep reading the order */
    poll: boolean
    /** ask for the order's page, again and again until it comes */
    post: boolean
    /** keep reading the account, which opens the gate once the money is booked */
    refreshAccount: boolean
    offerCrypto: boolean
    /** ask now instead of at the next turn; after a tap without an answer, do that tap again */
    offerRetry: boolean
    /** load the provider's page again */
    offerReload: boolean
    /** support first, then Home */
    offerSupport: boolean
}

/** The last known progress of the order, by rules 1 and 2. */
function lastKnown(get: Heard, post: Heard): { progress: CardOrderProgress | null; asked: number } {
    const ended = (['delivered', 'failed'] as const).flatMap((end) => [get, post].filter((h) => h.progress === end))
    const { progress, progressAsked } = ended[0] ?? (post.progressAsked > get.progressAsked ? post : get)
    return { progress, asked: progressAsked }
}

/** Rule 5: what the tap does once its read is folded into `get`. */
export function afterTap(get: Heard, post: Heard): 'goOn' | 'showOrder' | 'stay' {
    if (isUnanswered(get)) return 'stay'
    switch (lastKnown(get, post).progress) {
        case 'paying':
        case 'processing':
        case 'unknown':
        case 'delivered':
            return 'showOrder'
        default:
            return 'goOn'
    }
}

export function decide({ chosen, get, post, page, frame, long, tapUnansweredAsked }: CardFacts): CardDecision {
    const show = (screen: CardScreen, rest: Partial<CardDecision> = {}): CardDecision => ({
        screen,
        declined: false,
        poll: false,
        post: false,
        refreshAccount: false,
        offerCrypto: false,
        offerRetry: false,
        offerReload: false,
        offerSupport: false,
        ...rest,
    })
    const { progress, asked } = lastKnown(get, post)

    switch (progress) {
        case 'delivered':
            return show('arriving', { refreshAccount: true, offerSupport: long })
        case 'failed':
            return show('failed', { offerCrypto: true })
        case 'processing':
            return show('processing', { poll: true, offerSupport: long })
        case 'unknown':
            return show('unknown', { poll: true, offerSupport: true })
        case 'paying':
            // the bank can ask its own question in the page, so it is fetched when it is not here, unless refused
            if (!page) return show('processing', { poll: true, post: post.refusedAsked < asked, offerSupport: long })
            return show('checkout', { poll: true, offerSupport: frame === 'slow' || (frame === 'none' && long) })
    }

    // nothing below may have taken money, as far as the last answer goes: a tap asks again (rule 5)
    const tapUnanswered = tapUnansweredAsked > Math.max(lastAnswer(get), lastAnswer(post))
    const orCrypto = tapUnanswered ? { offerRetry: true, offerSupport: true } : { offerCrypto: true }
    const refused = Math.max(get.refusedAsked, post.refusedAsked) > asked
    if (progress) {
        if (refused) return show('unavailable', orCrypto)
        if (page) {
            const stuck = frame === 'slow'
            return show('checkout', {
                declined: progress === 'declined',
                poll: true,
                post: progress === 'expired',
                offerReload: stuck && !tapUnanswered,
                ...(stuck && orCrypto),
            })
        }
        return show(isUnanswered(post) ? 'loadFailed' : 'opening', {
            poll: true,
            post: true,
            offerRetry: isUnanswered(post),
        })
    }

    if (!chosen) {
        if (refused) return show('noOrder')
        return show(isUnanswered(get) ? 'loadFailed' : 'opening', { poll: true, offerRetry: isUnanswered(get) })
    }
    // crypto only once a read after the refusal has confirmed that no payment runs, in another tab for example
    if (post.refusedAsked) {
        if (get.refusedAsked > post.refusedAsked) return show('unavailable', orCrypto)
        return show(isUnanswered(get) ? 'loadFailed' : 'opening', { poll: true, offerRetry: isUnanswered(get) })
    }
    return show(isUnanswered(post) ? 'loadFailed' : 'opening', {
        poll: isUnanswered(post),
        post: true,
        offerRetry: isUnanswered(post),
    })
}

/** How often each question may be asked. The provider answers 360 reads a minute for all of Peanut together, and our API
 *  takes 10 POSTs a minute from one person. */
export const GET_EVERY_MS = 5_000
export const POST_EVERY_MS = 15_000

/** The one question to ask next and when, or null. `gotAt` = the end of the last GET, `postedAt` = the start of the last POST. */
export function nextQuestion(
    { poll, post }: Pick<CardDecision, 'poll' | 'post'>,
    { gotAt, postedAt }: { gotAt: number; postedAt: number }
): { ask: 'get' | 'post'; at: number } | null {
    const get = poll ? { ask: 'get' as const, at: gotAt + GET_EVERY_MS } : null
    const renew = post ? { ask: 'post' as const, at: postedAt + POST_EVERY_MS } : null
    if (!get || !renew) return get ?? renew
    return renew.at <= get.at ? renew : get
}
