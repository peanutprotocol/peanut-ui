import { RewardReason } from '@/constants/api-enums.generated'
import {
    REFERRAL_V3_INVITE_DEPOSIT_MIN_USD,
    REFERRAL_V3_INVITE_PAYMENT_NUMBER,
    REFERRAL_V3_INVITE_PROMPT_COOLDOWN_DAYS,
    REFERRAL_V3_INVITE_PROMPT_STATES,
} from '@/constants/referral-v3.consts'
import type { Reward } from '@/services/rewards'
import type { HistoryEntry } from '@/utils/history.utils'

/** the event that opens the referral v3 invite prompt; it picks the prompt's title */
export type ReferralInviteTrigger = 'friend-reward' | 'friend-step' | 'deposit' | 'third-payment'

const DAY_MS = 24 * 60 * 60 * 1000
const REWARD_TRIGGERS: Partial<Record<Reward['reason'], ReferralInviteTrigger>> = {
    [RewardReason.REFERRAL_FRIEND]: 'friend-reward',
    [RewardReason.REFERRAL_INVITER]: 'friend-step',
}
const DEPOSIT_KINDS = new Set(['ONRAMP', 'CRYPTO_DEPOSIT'])
// money the user paid to someone; withdrawals to their own bank or wallet are not payments
const PAYMENT_KINDS = new Set([
    'DIRECT_TRANSFER',
    'P2P_SEND',
    'P2P_REQUEST_FULFILL',
    'SEND_LINK',
    'QR_PAY',
    // a card spend is one CARD_SPEND_AUTH row that goes from PENDING to COMPLETED
    'CARD_SPEND_AUTH',
])
// a bridge onramp shows its own final state, a claimed send link shows CLAIMED; every other kind shows COMPLETED
const SETTLED = new Set(['COMPLETED', 'PAYMENT_PROCESSED', 'CLAIMED'])

// the entry's own time (creation or arrival), never completedAt: for a bridge onramp the api fills
// completedAt from the row's updatedAt, so any later write would make an old deposit look new
const timeOf = (entry: HistoryEntry): number => new Date(entry.timestamp).getTime()

/**
 * the newest recent trigger, or false. "recent" is the cooldown: an answer snoozes the prompt that
 * long, so an event that already opened it has aged out when the snooze ends.
 * null while GET /rewards or Home's history page loads; false with the flag off.
 */
export function inviteTriggerFact(input: {
    flagOn: boolean
    rewards: readonly Reward[] | undefined
    history: readonly HistoryEntry[] | undefined
    /** the page holds the user's whole history, so it can count their payments */
    historyComplete: boolean
    now: number
}): ReferralInviteTrigger | false | null {
    if (!input.flagOn) return false
    if (!input.rewards || !input.history) return null
    const events: [ReferralInviteTrigger, number][] = []
    for (const reward of input.rewards) {
        const trigger = REWARD_TRIGGERS[reward.reason]
        if (trigger && REFERRAL_V3_INVITE_PROMPT_STATES.includes(reward.state))
            events.push([trigger, Date.parse(reward.unlocksAt)])
    }
    const settled = input.history.filter((entry) => SETTLED.has(entry.status) && !entry.extraData?.isRefund)
    for (const entry of settled) {
        if (
            DEPOSIT_KINDS.has(entry.extraData?.kind ?? '') &&
            Number(entry.extraData?.usdAmount) >= REFERRAL_V3_INVITE_DEPOSIT_MIN_USD
        )
            events.push(['deposit', timeOf(entry)])
    }
    // ponytail: counts Home's latest page only (50 rows); a longer history cannot tell its third payment, so it never fires
    if (input.historyComplete) {
        const payments = settled
            .filter((entry) => PAYMENT_KINDS.has(entry.extraData?.kind ?? '') && entry.userRole === 'SENDER')
            .map(timeOf)
            .sort((a, b) => a - b)
        const nth = payments[REFERRAL_V3_INVITE_PAYMENT_NUMBER - 1]
        if (nth !== undefined) events.push(['third-payment', nth])
    }
    const window = REFERRAL_V3_INVITE_PROMPT_COOLDOWN_DAYS * DAY_MS
    const recent = events.filter(([, at]) => input.now - at >= 0 && input.now - at < window)
    if (!recent.length) return false
    return recent.reduce((newest, event) => (event[1] > newest[1] ? event : newest))[0]
}
