import { run } from '@/features/attention/__tests__/legacy-manager.fixture'
import type { JourneyState } from '@/features/attention/types'
import type { Reward } from '@/services/rewards'
import type { HistoryEntry } from '@/utils/history.utils'
import { REWARDS_EXAMPLE, REWARDS_FIRST_FRIEND_REWARD } from '../__fixtures__/rewards'
import { inviteTriggerFact, type ReferralInviteTrigger } from '../inviteTrigger'

const NOW = Date.parse('2026-10-12T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const ago = (days: number) => new Date(NOW - days * DAY).toISOString()

const friendReward = REWARDS_FIRST_FRIEND_REWARD.rewards[0]
const reward = (patch: Partial<Reward>): Reward => ({ ...friendReward, unlocksAt: ago(1), ...patch })

let n = 0
const entry = (kind: string, patch: Partial<HistoryEntry> = {}, usd = '25'): HistoryEntry =>
    ({
        uuid: `entry-${++n}`,
        type: 'TRANSACTION_INTENT',
        timestamp: new Date(ago(1)),
        amount: usd,
        chainId: '42161',
        tokenSymbol: 'USDC',
        tokenAddress: '0x',
        status: 'COMPLETED',
        userRole: kind === 'ONRAMP' || kind === 'CRYPTO_DEPOSIT' ? 'RECIPIENT' : 'SENDER',
        recipientAccount: { identifier: 'x', type: 'peanut-wallet', isUser: true },
        extraData: { kind, usdAmount: usd },
        ...patch,
    }) as HistoryEntry
const deposit = (usd: string, patch: Partial<HistoryEntry> = {}) => entry('ONRAMP', patch, usd)
const payment = (daysAgo: number) => entry('DIRECT_TRANSFER', { timestamp: new Date(ago(daysAgo)) })

const trigger = (
    facts: { rewards?: Reward[]; history?: HistoryEntry[]; historyComplete?: boolean; flagOn?: boolean } = {}
) =>
    inviteTriggerFact({
        flagOn: facts.flagOn ?? true,
        rewards: facts.rewards ?? [],
        history: facts.history ?? [],
        historyComplete: facts.historyComplete ?? true,
        now: NOW,
    })

describe('what opens the invite prompt', () => {
    it('a deposit of $10 or more, by bank or crypto', () => {
        expect(trigger({ history: [deposit('10')] })).toBe('deposit')
        expect(trigger({ history: [entry('CRYPTO_DEPOSIT', {}, '250')] })).toBe('deposit')
    })

    it('not a deposit under $10, one still on its way, or one older than a week', () => {
        expect(trigger({ history: [deposit('9.99')] })).toBe(false)
        expect(trigger({ history: [deposit('50', { status: 'PENDING' })] })).toBe(false)
        expect(trigger({ history: [deposit('50', { timestamp: new Date(ago(8)) })] })).toBe(false)
    })

    // a later write to a bridge row moves its completedAt to that write; the deposit is still old
    it('dates a deposit by its own time, not completedAt', () => {
        const bridge = (createdDaysAgo: number) =>
            deposit('50', { timestamp: new Date(ago(createdDaysAgo)), completedAt: new Date(NOW).toISOString() })
        expect(trigger({ history: [bridge(30)] })).toBe(false)
        expect(trigger({ history: [bridge(0)] })).toBe('deposit')
    })

    it('the third payment, not the second', () => {
        expect(trigger({ history: [payment(1), payment(2)] })).toBe(false)
        expect(trigger({ history: [payment(1), payment(2), payment(3)] })).toBe('third-payment')
    })

    it('counts only payments the user made that went through', () => {
        const received = entry('DIRECT_TRANSFER', { userRole: 'RECIPIENT' })
        const failed = entry('QR_PAY', { status: 'FAILED' })
        expect(trigger({ history: [payment(1), payment(2), received, failed] })).toBe(false)
    })

    // the api shows a claimed send link as CLAIMED, not COMPLETED
    it('counts a claimed send link as a payment', () => {
        const claimed = entry('SEND_LINK', { status: 'CLAIMED' })
        expect(trigger({ history: [payment(1), payment(2), claimed] })).toBe('third-payment')
    })

    // a third payment that is already old is not a moment to ask
    it('not a third payment older than a week, nor one Home cannot count', () => {
        expect(trigger({ history: [payment(8), payment(9), payment(10), payment(1)] })).toBe(false)
        expect(trigger({ history: [payment(1), payment(2), payment(3)], historyComplete: false })).toBe(false)
    })

    it("a friend's new step: an inviter reward that passed the fake-account screen", () => {
        expect(trigger({ rewards: [reward({ reason: 'REFERRAL_INVITER', state: 'AVAILABLE' })] })).toBe('friend-step')
        expect(trigger({ rewards: [reward({ reason: 'REFERRAL_INVITER', state: 'LOCKED' })] })).toBe(false)
    })

    // every one of these states exists only after the fake-account screen passed
    it.each(['AVAILABLE', 'EXPIRING', 'SPENT', 'EXPIRED'] as const)("the friend's own reward in state %s", (state) =>
        expect(trigger({ rewards: [reward({ state })] })).toBe('friend-reward')
    )

    // GET /rewards carries no screened_at, so a LOCKED reward may be an unscreened farm
    it.each(['LOCKED', 'IN_REVIEW', 'FORFEITED'] as const)("not the friend's reward in state %s", (state) => {
        expect(trigger({ rewards: [reward({ state })] })).toBe(false)
    })

    it('not a bounty, nor a reward older than a week', () => {
        expect(trigger({ rewards: [reward({ reason: 'BUG_BOUNTY' })] })).toBe(false)
        expect(trigger({ rewards: [reward({ unlocksAt: ago(8) })] })).toBe(false)
    })

    it('names the newest trigger when several are recent', () => {
        const friend = reward({ unlocksAt: ago(3) })
        expect(trigger({ rewards: [friend], history: [deposit('20', { timestamp: new Date(ago(1)) })] })).toBe(
            'deposit'
        )
    })

    it('is unknown while either read loads, and nothing with the flag off', () => {
        expect(
            inviteTriggerFact({ flagOn: true, rewards: undefined, history: [], historyComplete: true, now: NOW })
        ).toBeNull()
        expect(
            inviteTriggerFact({ flagOn: true, rewards: [], history: undefined, historyComplete: false, now: NOW })
        ).toBeNull()
        expect(trigger({ flagOn: false, history: [deposit('100')] })).toBe(false)
        expect(trigger({ rewards: REWARDS_EXAMPLE.rewards.filter((r) => r.reason === 'BUG_BOUNTY') })).toBe(false)
    })
})

const settled: Partial<JourneyState> = {
    now: NOW,
    activated: true,
    onboarding: {
        verify: 'done',
        addMoneyDone: true,
        firstPaymentDone: true,
        firstPaymentRoute: 'card_qr',
        step: 'completed',
    },
}
const withTrigger = (referralInviteTrigger: ReferralInviteTrigger | false | null) => ({
    ...settled,
    referralInviteTrigger,
})

describe('referral-invite ask', () => {
    it.each(['deposit', 'third-payment', 'friend-step', 'friend-reward'] as const)('interrupts on a %s', (kind) => {
        expect(run(withTrigger(kind)).interrupt).toBe('referral-invite')
    })

    it('stays quiet without a trigger, with the flag off, and on a device whose state predates the field', () => {
        expect(run(withTrigger(false)).interrupt).toBeNull()
        const flagOff = trigger({ flagOn: false, history: [deposit('100')] })
        expect(run(withTrigger(flagOff)).interrupt).toBeNull()
        expect(run(settled).interrupt).toBeNull()
    })

    it('waits while its reads load', () => {
        const decision = run(withTrigger(null))
        expect(decision.interrupt).toBeNull()
        expect(decision.trace.verdicts['referral-invite']).toBe('unknown')
    })

    // any answer snoozes the ask for a week; a different trigger inside that week still waits
    it('opens at most once a week, across triggers', () => {
        const answered = { 'referral-invite': { snoozedUntil: new Date(NOW + 4 * DAY).toISOString() } }
        expect(run(withTrigger('third-payment'), {}, answered).interrupt).toBeNull()
        expect(run({ ...withTrigger('friend-step'), now: NOW + 5 * DAY }, {}, answered).interrupt).toBe(
            'referral-invite'
        )
    })

    // a show the user never answered (the app killed mid-prompt) still holds the week
    it('holds a week after its last show, answered or not', () => {
        const shown = (daysAgo: number) => ({
            'referral-invite': { shownAt: [new Date(NOW - daysAgo * DAY).toISOString()] },
        })
        const held = run(withTrigger('deposit'), {}, shown(1))
        expect(held.interrupt).toBeNull()
        expect(held.trace.reasons['referral-invite']).toBe('show cooldown')
        expect(run(withTrigger('deposit'), {}, shown(8)).interrupt).toBe('referral-invite')
    })

    it('keeps the prompt on screen after its own show is recorded', () => {
        const justShown = { 'referral-invite': { shownAt: [new Date(NOW).toISOString()] } }
        const decision = run(withTrigger('deposit'), { openInterrupt: 'referral-invite' }, justShown)
        expect(decision.interrupt).toBe('referral-invite')
    })

    it('never interrupts a second time in a session', () => {
        const decision = run(withTrigger('deposit'), { interruptsThisSession: ['push-home-fallback'] })
        expect(decision.interrupt).toBeNull()
    })
})
