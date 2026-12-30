import type { AccountOrderAnswer } from '../accountOrder'
import { accountOrderStep, paymentFor, unfinishedPayment } from '../accountOrder'
import type { ExtraAccountPayment } from '../types'

const listed = (over: Partial<ExtraAccountPayment> = {}): ExtraAccountPayment => ({
    method: 'SEPA_EU',
    currency: 'EUR',
    status: 'confirming',
    amountUsd: 10,
    chargeId: 'charge-1',
    ...over,
})
const answer = (outcome: string, status?: string, chargeId = 'charge-1') =>
    ({
        outcome,
        ...(status && { payment: { chargeId, amountUsd: 10, months: 6, status } }),
    }) as AccountOrderAnswer

describe('accountOrderStep', () => {
    it.each([
        ['nothing asked yet', undefined, undefined, 'offer'],
        ['the charge can be paid', answer('payment_required', 'open'), undefined, 'pay'],
        ['its payment is on its way', answer('payment_required', 'confirming'), undefined, 'pay'],
        ['support has to look', answer('payment_required', 'review'), undefined, 'review'],
        ['paid, no answer from the bank partner', answer('opening', 'opening'), undefined, 'opening'],
        ['it did not open', answer('payment_refunded', 'refund_owed'), undefined, 'refund_owed'],
        ['opened', answer('opened'), undefined, 'done'],
        ['renewed', answer('renewed'), undefined, 'done'],
        ['another check comes first', answer('endorsement_pending'), undefined, 'gated'],
    ])('%s', (_name, given, read, step) => {
        expect(accountOrderStep(given, read)).toBe(step)
    })

    it('picks up a payment the read lists, with no answer in this app yet', () => {
        expect(accountOrderStep(undefined, listed())).toBe('checking')
        expect(accountOrderStep(undefined, listed({ status: 'opening' }))).toBe('opening')
        expect(accountOrderStep(undefined, listed({ status: 'review' }))).toBe('review')
    })

    it('follows the read when it is ahead of the answer about the same payment', () => {
        const open = answer('payment_required', 'open')
        expect(accountOrderStep(open, listed({ status: 'opening' }))).toBe('opening')
        expect(accountOrderStep(answer('opening', 'opening'), listed({ status: 'refunded' }))).toBe('refunded')
    })

    it('resumes a local send before offering another payment, unless it came back', () => {
        expect(accountOrderStep(undefined, undefined, 'charge-1')).toBe('pay')
        const refund = listed({ status: 'refunded' })
        expect(accountOrderStep(undefined, refund, 'charge-1')).toBe('offer')
        expect(accountOrderStep(undefined, refund, 'charge-2')).toBe('pay')
    })

    it('lets an older refund stop neither a new offer nor a new payment', () => {
        const old = listed({ status: 'refunded', chargeId: 'charge-0' })
        expect(accountOrderStep(undefined, old)).toBe('offer')
        expect(accountOrderStep(answer('payment_required', 'open'), old)).toBe('pay')
    })

    it('stays done when the read still lists the payment as opening', () => {
        expect(accountOrderStep(answer('opened'), listed({ status: 'opening' }))).toBe('done')
    })
})

describe('the payment of one account', () => {
    const renewal = listed({ depositAccountId: 'acct-eur', chargeId: 'renewal' })

    it('is the unfinished one, else the last', () => {
        const refunded = listed({ status: 'refunded', chargeId: 'old' })
        expect(paymentFor([listed(), refunded], 'SEPA_EU')?.chargeId).toBe('charge-1')
        expect(paymentFor([refunded], 'SEPA_EU')?.chargeId).toBe('old')
        expect(unfinishedPayment([refunded], 'SEPA_EU')).toBeUndefined()
        expect(paymentFor([listed()], 'ACH_US')).toBeUndefined()
    })

    it('for an account the user holds is only a payment for more months of it', () => {
        expect(paymentFor([listed(), renewal], 'SEPA_EU', { id: 'acct-eur' })?.chargeId).toBe('renewal')
        expect(paymentFor([listed()], 'SEPA_EU', { id: 'acct-eur' })).toBeUndefined()
    })
})
