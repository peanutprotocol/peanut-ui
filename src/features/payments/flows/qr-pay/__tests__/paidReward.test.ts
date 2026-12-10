import { pixPaidPerk, withPayback, type PaidReward } from '../paidReward'

const perk = {
    eligible: true as const,
    discountPercentage: 0,
    claimed: false as const,
    sponsoredUsd: 1,
    reason: 'Pix cashback',
    usageId: 'usage-1',
    payoutStatus: 'pending' as const,
}

describe('pixPaidPerk: the QR reward of a payment on the Pix pay routes, in the success view’s shape', () => {
    it('names the sponsored amount as Manteca’s completion does', () => {
        expect(pixPaidPerk({ state: 'paid', perk })).toEqual({
            eligible: true,
            discountPercentage: 0,
            claimed: false,
            amountSponsored: 1,
            txHash: undefined,
            usageId: 'usage-1',
            payoutStatus: 'pending',
        })
    })

    it.each(['refunding', 'refunded', 'cancelled', 'processing'] as const)(
        'shows nothing for a %s payment, whatever the read carries',
        (state) => {
            expect(pixPaidPerk({ state, perk })).toBeNull()
        }
    )

    // review 2, finding 7: the read's `claimed` is always false; a paid-out reward was claimed
    it('reads a reward already paid out as claimed, so a reload does not offer the hold again', () => {
        const paidOut = { ...perk, payoutStatus: 'completed' as const, txHash: '0xabc' }
        expect(pixPaidPerk({ state: 'paid', perk: paidOut })).toMatchObject({ claimed: true, txHash: '0xabc' })
        expect(pixPaidPerk({ state: 'paid', perk })).toMatchObject({ claimed: false })
    })

    // the API's selfPay (a1c2b82d9); a read without the field is an older API: not self-pay
    it('shows nothing for a payment to the user’s own account', () => {
        expect(pixPaidPerk({ state: 'paid', perk, selfPay: true })).toBeNull()
        expect(pixPaidPerk({ state: 'paid', perk, selfPay: false })).toMatchObject({ eligible: true })
        expect(pixPaidPerk({ state: 'paid', perk })).toMatchObject({ eligible: true })
    })

    it('shows nothing while the reward is not issued', () => {
        expect(pixPaidPerk({ state: 'paid', perk: null })).toBeNull()
        expect(pixPaidPerk(undefined)).toBeNull()
    })
})

// TASK-25833: rewards v3 pays back on the history entry, with no perk on the payment
describe('withPayback: the Rewards payback of a paid payment, in the perk’s shape', () => {
    const paid = (rewardPerk: PaidReward['perk'] = null): PaidReward => ({
        paymentId: 'qr-1',
        merchantName: 'Test Merchant',
        perk: rewardPerk,
    })

    it.each(['PENDING', 'PAID'] as const)('shows a %s payback as an offered reward with its amount', (state) => {
        expect(withPayback(paid(), { amountUsd: 0.89, state })).toEqual({
            paymentId: 'qr-1',
            merchantName: 'Test Merchant',
            source: 'payback',
            perk: { eligible: true, discountPercentage: 0, amountSponsored: 0.89, claimed: false },
        })
    })

    // the hold showed again on a view that mounted again, and the shown events fired twice
    it('reads as claimed once the flow recorded the reveal, so it is not offered again', () => {
        expect(withPayback(paid(), { amountUsd: 0.89, state: 'PAID' }, true)?.perk?.claimed).toBe(true)
    })

    it('shows nothing before the API reports a payback', () => {
        expect(withPayback(paid(), undefined)).toEqual(paid())
    })

    it.each([0, -1, Number.NaN])('shows nothing for a payback of %s', (amountUsd) => {
        expect(withPayback(paid(), { amountUsd, state: 'PENDING' })).toEqual(paid())
    })

    it('shows nothing for a state that is not PENDING or PAID', () => {
        expect(withPayback(paid(), { amountUsd: 0.89, state: 'CANCELLED' as 'PAID' })).toEqual(paid())
    })

    it('keeps a reserved perk: the payment shows it as before', () => {
        const withPerk = paid({ eligible: true, discountPercentage: 5, amountSponsored: 0.5 })
        expect(withPayback(withPerk, { amountUsd: 0.89, state: 'PENDING' })).toBe(withPerk)
    })

    it('shows the payback over a perk the API did not reserve', () => {
        const notReserved = paid({ eligible: false, discountPercentage: 5 })
        expect(withPayback(notReserved, { amountUsd: 0.89, state: 'PAID' })?.perk?.amountSponsored).toBe(0.89)
    })

    it('has no reward without a paid payment', () => {
        expect(withPayback(null, { amountUsd: 0.89, state: 'PAID' })).toBeNull()
    })
})
