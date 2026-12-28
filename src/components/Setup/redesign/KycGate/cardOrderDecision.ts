import type { CardOrderProgress } from '@/services/kyc-card-step'

/**
 * What the card screen does, decided in one place from what the API said. Pure: the hook (useKycGateCardOrder) asks,
 * tells `hear` and `decide`, and acts. The rules:
 *
 * 1. An order that ended (`delivered`, `failed`) stays ended, whatever else is heard. `delivered` beats `failed`: the
 *    wrong one of the two would ask for a second payment.
 * 2. Otherwise the answer that was asked for last wins. An answer can arrive after a newer one.
 * 3. While the last known progress may still take money (`paying`, `processing`, `unknown`), reading never stops and
 *    crypto is never offered: it would be a second payment. A refusal or an error does not change that.
 * 4. Every state before the end has a way forward: something that runs by itself, or something to tap.
 */

export type CheckoutPage = { provider: string; checkoutUrl: string }

/** What one endpoint has said so far. `asked` numbers count the questions, over both endpoints; 0 = never. */
export type Heard = {
    progress: CardOrderProgress | null
    progressAsked: number
    /** 409: no order, or one that may not be paid */
    refusedAsked: number
    /** the last question got no answer */
    failed: boolean
}
export const NOTHING_HEARD: Heard = { progress: null, progressAsked: 0, refusedAsked: 0, failed: false }

/** Folds one answer in. Null = refused. A failure keeps what was known, and an answer to an older question is dropped. */
export function hear(before: Heard, asked: number, answer: CardOrderProgress | null | 'no-answer'): Heard {
    if (answer === 'no-answer') return { ...before, failed: true }
    if (answer === null) return { ...before, refusedAsked: Math.max(before.refusedAsked, asked), failed: false }
    if (asked < before.progressAsked && !isFinal(answer)) return { ...before, failed: false }
    if (before.progress === 'delivered' || (before.progress === 'failed' && answer !== 'delivered'))
        return { ...before, failed: false }
    return { ...before, progress: answer, progressAsked: asked, failed: false }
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
    /** ask now instead of at the next turn */
    offerRetry: boolean
    /** load the provider's page again */
    offerReload: boolean
    /** support first, then Home */
    offerSupport: boolean
}

const isFinal = (progress: CardOrderProgress) => progress === 'delivered' || progress === 'failed'

/** The last known progress of the order, by rules 1 and 2. */
function lastKnown(get: Heard, post: Heard): { progress: CardOrderProgress | null; asked: number } {
    const ended = (['delivered', 'failed'] as const).flatMap((end) => [get, post].filter((h) => h.progress === end))
    const { progress, progressAsked } = ended[0] ?? (post.progressAsked > get.progressAsked ? post : get)
    return { progress, asked: progressAsked }
}

export function decide({ chosen, get, post, page, frame, long }: CardFacts): CardDecision {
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

    // nothing below may have taken money
    const refused = Math.max(get.refusedAsked, post.refusedAsked) > asked
    if (progress) {
        if (refused) return show('unavailable', { offerCrypto: true })
        if (page) {
            const stuck = frame === 'slow'
            return show('checkout', {
                declined: progress === 'declined',
                poll: true,
                post: progress === 'expired',
                offerReload: stuck,
                offerCrypto: stuck,
            })
        }
        return show(post.failed ? 'loadFailed' : 'opening', { poll: true, post: true, offerRetry: post.failed })
    }

    if (!chosen) {
        if (refused) return show('noOrder')
        return show(get.failed ? 'loadFailed' : 'opening', { poll: true, offerRetry: get.failed })
    }
    // crypto only once the read has confirmed that no payment runs, in another tab for example
    if (post.refusedAsked) {
        if (get.refusedAsked) return show('unavailable', { offerCrypto: true })
        return show(get.failed ? 'loadFailed' : 'opening', { poll: true, offerRetry: get.failed })
    }
    return show(post.failed ? 'loadFailed' : 'opening', { poll: post.failed, post: true, offerRetry: post.failed })
}
