import type { CardOrderProgress } from '@/services/kyc-card-step'
import {
    type CardDecision,
    afterTap,
    type CardFacts,
    decide,
    type FrameState,
    hear,
    GET_EVERY_MS,
    type Heard,
    nextQuestion,
    NOTHING_HEARD,
    POST_EVERY_MS,
} from '../cardOrderDecision'

const PROGRESS: readonly CardOrderProgress[] = [
    'waiting',
    'declined',
    'expired',
    'paying',
    'processing',
    'unknown',
    'delivered',
    'failed',
]
const FINAL = ['delivered', 'failed']
/** money may be on its way */
const IN_FLIGHT = ['paying', 'processing', 'unknown']
const PAGE = { provider: 'Crossmint', checkoutUrl: 'https://checkout.test/1' }
const BOOLEANS = [false, true]

/**
 * Every input. A progress was asked for 10th or 20th, so either endpoint can hold the newer one; a refusal came never,
 * before both, between them or after both; a question stayed unanswered never, between them or last of all; and so did
 * the read of a tap, never or last of all.
 */
function* everyInput(): Generator<CardFacts> {
    const heard = function* (progressAsked: number): Generator<Heard> {
        for (const progress of [null, ...PROGRESS])
            for (const refusedAsked of [0, 5, 15, 30])
                for (const unansweredAsked of [0, 12, 40])
                    yield { progress, progressAsked: progress ? progressAsked : 0, refusedAsked, unansweredAsked }
    }
    for (const [getAsked, postAsked] of [
        [10, 20],
        [20, 10],
    ])
        for (const get of heard(getAsked))
            for (const post of heard(postAsked))
                for (const chosen of BOOLEANS)
                    for (const page of [null, PAGE])
                        for (const frame of ['none', 'loading', 'slow', 'loaded'] as FrameState[])
                            for (const long of BOOLEANS)
                                for (const tapUnansweredAsked of [0, 41])
                                    yield { chosen, get, post, page, frame, long, tapUnansweredAsked }
}

/** The rules' own reading of the input, written apart from the code under test. */
function known({ get, post }: CardFacts): { progress: string | null; asked: number } {
    const heard = [get, post].filter(({ progress }) => progress)
    const delivered = heard.filter(({ progress }) => progress === 'delivered')
    const ended = delivered.length ? delivered : heard.filter(({ progress }) => progress === 'failed')
    const [newest] = (ended.length ? ended : heard).sort((a, b) => b.progressAsked - a.progressAsked)
    return newest ? { progress: newest.progress, asked: newest.progressAsked } : { progress: null, asked: 0 }
}
const refusedSince = ({ get, post }: CardFacts, asked: number) => get.refusedAsked > asked || post.refusedAsked > asked

/** Runs a rule over every input and returns the first inputs that break it. */
function broken(rule: (facts: CardFacts, decision: CardDecision) => boolean) {
    const found: unknown[] = []
    for (const facts of everyInput()) {
        const decision = decide(facts)
        if (!rule(facts, decision)) found.push({ facts, decision })
        if (found.length === 3) break
    }
    return found
}

test('the table covers every combination', () => {
    let count = 0
    for (const _ of everyInput()) count++
    expect(count).toBe(2 * (9 * 4 * 3) ** 2 * 2 * 2 * 4 * 2 * 2)
})

describe('for every input', () => {
    test('1. an order that ended shows its end, and nothing is asked about it any more', () => {
        expect(
            broken((facts, { screen, poll, post }) => {
                const { progress } = known(facts)
                if (!progress || !FINAL.includes(progress)) return screen !== 'arriving' && screen !== 'failed'
                return !poll && !post && screen === (progress === 'delivered' ? 'arriving' : 'failed')
            })
        ).toEqual([])
    })

    test('2. the answer asked for last wins: an older progress changes nothing', () => {
        expect(
            broken((facts, decision) => {
                if (FINAL.includes(known(facts).progress ?? '')) return true
                const older = facts.get.progressAsked < facts.post.progressAsked ? 'get' : 'post'
                const without = { ...facts, [older]: { ...facts[older], progress: null, progressAsked: 0 } }
                if (!facts.get.progress || !facts.post.progress) return true
                return JSON.stringify(decide(without)) === JSON.stringify(decision)
            })
        ).toEqual([])
    })

    test('3. while money may be on its way, reading never stops and no second payment is offered', () => {
        expect(
            broken((facts, { poll, offerCrypto, offerReload }) => {
                if (!IN_FLIGHT.includes(known(facts).progress ?? '')) return true
                return poll && !offerCrypto && !offerReload
            })
        ).toEqual([])
    })

    test('4. every screen has a way forward, by itself or with a tap', () => {
        expect(
            broken((_facts, d) => {
                const byItself = d.poll || d.post || d.refreshAccount || d.screen === 'noOrder'
                return byItself || d.offerCrypto || d.offerRetry || d.offerReload || d.offerSupport
            })
        ).toEqual([])
    })

    test('5. a wait of a minute with money on its way leads to support', () => {
        expect(
            broken((facts, { offerSupport }) => {
                const { progress } = known(facts)
                const waits = progress === 'delivered' || IN_FLIGHT.includes(progress ?? '')
                // the page itself is up, and the person is in it
                const inPage = progress === 'paying' && facts.page && facts.frame !== 'none' && facts.frame !== 'slow'
                return !facts.long || !waits || !!inPage || offerSupport
            })
        ).toEqual([])
    })

    test('6. without a tap, an order is opened only after a read has found one', () => {
        expect(broken((facts, { post }) => !post || facts.chosen || known(facts).progress !== null)).toEqual([])
    })

    test('7. crypto comes only after a failed order, a refusal, or a page that does not load', () => {
        expect(
            broken((facts, { offerCrypto, screen }) => {
                if (!offerCrypto) return true
                const { progress, asked } = known(facts)
                if (progress === 'delivered') return false
                if (progress === null)
                    return facts.post.refusedAsked > 0 && facts.get.refusedAsked > facts.post.refusedAsked
                return (
                    progress === 'failed' ||
                    refusedSince(facts, asked) ||
                    (screen === 'checkout' && facts.frame === 'slow')
                )
            })
        ).toEqual([])
    })

    test('a question without an answer never brings crypto or a reload, and takes nothing back', () => {
        expect(
            broken((facts, decision) => {
                const answered = {
                    ...facts,
                    get: { ...facts.get, unansweredAsked: 0 },
                    post: { ...facts.post, unansweredAsked: 0 },
                }
                const without = decide(answered)
                return (
                    (!decision.offerCrypto || without.offerCrypto) &&
                    (!decision.offerReload || without.offerReload) &&
                    (!without.poll || decision.poll) &&
                    (!without.post || decision.post)
                )
            })
        ).toEqual([])
    })

    test('a tap whose read got no answer leaves "Try again" and support in place of crypto and the reload', () => {
        expect(
            broken((facts, decision) => {
                if (!facts.tapUnansweredAsked || known(facts).progress === 'failed') return true
                const without = decide({ ...facts, tapUnansweredAsked: 0 })
                if (!without.offerCrypto) return JSON.stringify(decision) === JSON.stringify(without)
                const { screen, offerCrypto, offerReload, offerRetry, offerSupport } = decision
                return screen === without.screen && !offerCrypto && !offerReload && offerRetry && offerSupport
            })
        ).toEqual([])
    })

    test('after a tap, crypto comes only with an answer that shows no payment', () => {
        const wrong: unknown[] = []
        for (const { get, post, ...facts } of everyInput()) {
            // the tap looks only at what the two endpoints said
            if (facts.chosen || facts.page || facts.frame !== 'none' || facts.long || facts.tapUnansweredAsked) continue
            for (const answer of [...PROGRESS, null, 'no-answer'] as const) {
                const read = hear(get, 50, answer)
                const { progress } = known({ get: read, post, ...facts })
                const mayPay = progress === 'delivered' || IN_FLIGHT.includes(progress ?? '')
                const expected = answer === 'no-answer' ? 'stay' : mayPay ? 'showOrder' : 'goOn'
                if (afterTap(read, post) !== expected) wrong.push({ get, post, answer })
                if (wrong.length === 3) return expect(wrong).toEqual([])
            }
        }
        expect(wrong).toEqual([])
    })

    test('8. the checkout shows only with a page, and a reload only for one that does not load', () => {
        expect(
            broken(({ page, frame }, { screen, offerReload }) => {
                return (
                    (screen !== 'checkout' || !!page) && (!offerReload || (screen === 'checkout' && frame === 'slow'))
                )
            })
        ).toEqual([])
    })
})

describe('the screens, by what is known', () => {
    const at = (progress: CardOrderProgress | null, asked = 1): Heard => ({
        ...NOTHING_HEARD,
        progress,
        progressAsked: progress ? asked : 0,
    })
    const refused = (asked = 1): Heard => ({ ...NOTHING_HEARD, refusedAsked: asked })
    const failed: Heard = { ...NOTHING_HEARD, unansweredAsked: 9 }
    const none = NOTHING_HEARD
    /** screen, then what runs and what is offered */
    const summary = (facts: Partial<CardFacts>) => {
        const nothing = { chosen: true, get: none, post: none, page: null, frame: 'none', long: false } as const
        const d = decide({ ...nothing, tapUnansweredAsked: 0, ...facts })
        const on = (Object.keys(d) as (keyof CardDecision)[]).filter((key) => d[key] === true)
        return [d.screen, ...on].join(' ')
    }

    test.each<[string, Partial<CardFacts>, string]>([
        ['tapped, nothing heard', {}, 'opening post'],
        ['tapped, the call fails', { post: failed }, 'loadFailed poll post offerRetry'],
        ['tapped and refused, not read yet', { post: refused() }, 'opening poll'],
        ['tapped and refused, the read fails', { post: refused(), get: failed }, 'loadFailed poll offerRetry'],
        ['tapped and refused, no order', { post: refused(), get: refused(2) }, 'unavailable offerCrypto'],
        ['tapped and refused, only an older read', { post: refused(2), get: refused() }, 'opening poll'],
        ['link, nothing heard', { chosen: false }, 'opening poll'],
        ['link, the read fails', { chosen: false, get: failed }, 'loadFailed poll offerRetry'],
        ['link, no order', { chosen: false, get: refused() }, 'noOrder'],
        ['link, an open order', { chosen: false, get: at('waiting') }, 'opening poll post'],
        ['no page, the call fails', { get: at('waiting'), post: failed }, 'loadFailed poll post offerRetry'],
        ['no page, renewed elsewhere', { post: at('expired') }, 'opening poll post'],
        ['waiting', { post: at('waiting'), page: PAGE, frame: 'loaded' }, 'checkout poll'],
        ['declined', { post: at('declined'), page: PAGE, frame: 'loaded' }, 'checkout declined poll'],
        ['expired', { post: at('expired'), page: PAGE, frame: 'loaded' }, 'checkout poll post'],
        ['the page hangs', { post: at('waiting'), page: PAGE, frame: 'slow' }, 'checkout poll offerCrypto offerReload'],
        [
            'the page hangs, and a question got no answer',
            { post: { ...at('expired'), unansweredAsked: 2 }, page: PAGE, frame: 'slow' },
            'checkout poll post offerCrypto offerReload',
        ],
        [
            'the page hangs, and the tap got no answer',
            { post: at('waiting'), page: PAGE, frame: 'slow', tapUnansweredAsked: 2 },
            'checkout poll offerRetry offerSupport',
        ],
        [
            'the page hangs, and a read answered after that tap',
            { post: at('waiting'), get: at('waiting', 3), page: PAGE, frame: 'slow', tapUnansweredAsked: 2 },
            'checkout poll offerCrypto offerReload',
        ],
        [
            'no order, and the tap got no answer',
            { post: refused(), get: refused(2), tapUnansweredAsked: 3 },
            'unavailable offerRetry offerSupport',
        ],
        ['refused since', { post: at('waiting'), get: refused(2), page: PAGE }, 'unavailable offerCrypto'],
        ['paying in the page', { post: at('paying'), page: PAGE, frame: 'loaded' }, 'checkout poll'],
        ['paying, the page hangs', { post: at('paying'), page: PAGE, frame: 'slow' }, 'checkout poll offerSupport'],
        ['paying in a browser, a minute', { post: at('paying'), page: PAGE, long: true }, 'checkout poll offerSupport'],
        ['paying without a page', { get: at('paying') }, 'processing poll post'],
        ['paying, the page refused', { get: at('paying'), post: refused(2) }, 'processing poll'],
        ['paying, the page call fails', { get: at('paying'), post: failed }, 'processing poll post'],
        ['processing', { get: at('processing') }, 'processing poll'],
        ['processing for a minute', { get: at('processing'), long: true }, 'processing poll offerSupport'],
        ['processing, refused since', { get: at('processing'), post: refused(2) }, 'processing poll'],
        ['unknown', { get: at('unknown') }, 'unknown poll offerSupport'],
        ['delivered', { get: at('delivered') }, 'arriving refreshAccount'],
        ['delivered for a minute', { get: at('delivered'), long: true }, 'arriving refreshAccount offerSupport'],
        ['delivered, then an odd read', { post: at('delivered'), get: at('expired', 2) }, 'arriving refreshAccount'],
        [
            'delivered, and failed says the other',
            { post: at('delivered'), get: at('failed', 2) },
            'arriving refreshAccount',
        ],
        ['failed', { get: at('failed') }, 'failed offerCrypto'],
    ])('%s', (_name, facts, expected) => {
        expect(summary(facts)).toBe(expected)
    })
})

describe('hear', () => {
    const waiting = hear(NOTHING_HEARD, 3, 'waiting')
    test('an order that ended keeps its end', () => {
        expect(hear(hear(waiting, 4, 'delivered'), 5, 'waiting')).toMatchObject({ progress: 'delivered' })
        expect(hear(hear(waiting, 4, 'delivered'), 5, 'failed')).toMatchObject({ progress: 'delivered' })
        expect(hear(hear(waiting, 4, 'failed'), 5, 'paying')).toMatchObject({ progress: 'failed' })
        expect(hear(hear(waiting, 4, 'failed'), 5, 'delivered')).toMatchObject({ progress: 'delivered' })
    })
    test('a refusal and a missing answer keep the last progress', () => {
        const unanswered = hear(waiting, 4, 'no-answer')
        expect(unanswered).toEqual({ ...waiting, unansweredAsked: 4 })
        expect(hear(unanswered, 5, null)).toEqual({ ...waiting, unansweredAsked: 4, refusedAsked: 5 })
        expect(hear(unanswered, 5, 'paying')).toMatchObject({ progress: 'paying', progressAsked: 5 })
    })
})

describe('nextQuestion', () => {
    const never = { gotAt: -Infinity, postedAt: -Infinity }
    test('nothing to ask', () => expect(nextQuestion({ poll: false, post: false }, never)).toBeNull())
    test('each at its own pace', () => {
        const times = { gotAt: 100, postedAt: 200 }
        expect(nextQuestion({ poll: true, post: false }, times)).toEqual({ ask: 'get', at: 100 + GET_EVERY_MS })
        expect(nextQuestion({ poll: false, post: true }, times)).toEqual({ ask: 'post', at: 200 + POST_EVERY_MS })
    })
    test('of two, the one that is due first; the page first when both are', () => {
        const both = { poll: true, post: true }
        expect(nextQuestion(both, never)?.ask).toBe('post')
        // a POST was stopped after 12 seconds: the read comes before the next try
        expect(nextQuestion(both, { gotAt: 0, postedAt: 0 })?.ask).toBe('get')
        expect(nextQuestion(both, { gotAt: 20_000, postedAt: 0 })?.ask).toBe('post')
    })
})
