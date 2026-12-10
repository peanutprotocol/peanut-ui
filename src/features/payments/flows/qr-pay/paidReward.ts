import type { QrPayment } from '@/services/manteca'
import type { PixPayment } from '@/services/pix'
import type { RewardsPaidBackView } from '@/utils/history.utils'

/** A QR payment's reward, in the shape the success view shows it (Manteca's QR completion's `perk`). */
export type QrPerk = NonNullable<QrPayment['perk']>

/** The paid payment the success view celebrates: its id, who was paid, and the reward it earned. */
export interface PaidReward {
    paymentId: string
    merchantName?: string
    perk: QrPerk | null
    /** Set when the reward is a Rewards payback (v3) shown in the perk's shape; a v2 perk leaves it out. */
    source?: 'payback'
}

/**
 * The paid payment's reward with the Rewards payback (v3) the history entry reports, in the perk's
 * shape, so the one card and hold show it. A reserved perk wins: the payment shows it as before.
 * No payback, or one without an amount, changes nothing: the screen never shows an amount the API
 * did not report. PENDING counts as earned, like a perk whose payout is pending (a refund can still
 * cancel it, which is rare). The hold is a reveal only; the payback lands either way.
 *
 * `revealed` is the flow's record that the user already held to reveal it. The API has no such fact
 * (PAID can come before the first hold), so like a perk's `claimed` it lasts as long as the flow.
 */
export function withPayback(
    reward: PaidReward | null,
    paidBack: RewardsPaidBackView | undefined,
    revealed = false
): PaidReward | null {
    if (!reward || reward.perk?.eligible || !paidBack || !(paidBack.amountUsd > 0)) return reward
    // any other state (a failed or cancelled payback from a newer API) is no reward to celebrate
    if (paidBack.state !== 'PENDING' && paidBack.state !== 'PAID') return reward
    return {
        ...reward,
        source: 'payback',
        perk: { eligible: true, discountPercentage: 0, amountSponsored: paidBack.amountUsd, claimed: revealed },
    }
}

/**
 * The QR reward a payment on the Pix pay routes earned (API-CONTRACT-M5 §3): the read's `perk`, which
 * has Manteca's shape with the sponsored amount named `sponsoredUsd`. Only a paid payment carries one;
 * a refunded or cancelled one shows none, whatever the read says.
 *
 * The read's `claimed` is always false; what it does say is a reward already paid out (`payoutStatus`
 * `completed`, with its `txHash`). That one reads as claimed, so a reload shows it revealed instead of
 * offering the hold again. A reward still `pending` cannot be told apart from one never revealed.
 *
 * A payment to the user's own account (`selfPay`) earns no reward, whatever the read carries; a read
 * without the field (an older API) is not one.
 */
export function pixPaidPerk(
    payment: (Pick<PixPayment, 'state' | 'perk'> & { selfPay?: boolean }) | undefined
): QrPerk | null {
    if (payment?.state !== 'paid' || !payment.perk || payment.selfPay === true) return null
    const { eligible, discountPercentage, claimed, sponsoredUsd, txHash, usageId, payoutStatus } = payment.perk
    return {
        eligible,
        discountPercentage,
        claimed: claimed || payoutStatus === 'completed',
        amountSponsored: sponsoredUsd,
        txHash,
        usageId,
        payoutStatus,
    }
}
