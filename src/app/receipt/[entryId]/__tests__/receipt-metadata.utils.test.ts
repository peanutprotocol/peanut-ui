/**
 * Chip review (PR #3017): completeHistoryEntry blanks a pending Bridge
 * OFFRAMP's `currency.amount` to '' (history.utils.ts) rather than leaving
 * the mirrored crypto-leg figure in place. `generateReceiptTitle` reads that
 * same field for the receipt page's <title> / link-preview text — without a
 * validity guard, `formatAmount('')` returns '0', so a pending ARS/BRL/EUR
 * withdrawal's title read "Receipt - Withdrawal of ARS 0" while the payout
 * was still in flight.
 */
import { generateReceiptTitle, receiptOgImageParams } from '../receipt-metadata.utils'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'

const baseTx = {
    direction: 'withdraw',
    amount: 30,
    userName: undefined,
    status: 'pending',
    tokenSymbol: 'USDC',
} as unknown as TransactionDetails

describe('generateReceiptTitle', () => {
    // tokenSymbol=USDC is realistic for a Peanut wallet OFFRAMP (the balance
    // side is always USDC) — a stablecoin, so falling out of the currency
    // branch lands on the plain `$amount` branch, not a token-amount one.
    it('falls back to $amount when currency.amount is blanked (pending OFFRAMP)', () => {
        const tx = { ...baseTx, currency: { amount: '', code: 'ARS' } } as TransactionDetails
        expect(generateReceiptTitle(tx)).toBe('Receipt - Withdrawal of $30')
    })

    it('falls back to $amount when currency.amount is missing entirely', () => {
        const tx = { ...baseTx, currency: { code: 'ARS' } as any } as TransactionDetails // deliberately missing `amount`
        expect(generateReceiptTitle(tx)).toBe('Receipt - Withdrawal of $30')
    })

    it('uses the real converted local amount once it is valid (completed OFFRAMP)', () => {
        const tx = { ...baseTx, status: 'completed', currency: { amount: '30000', code: 'ARS' } } as TransactionDetails
        expect(generateReceiptTitle(tx)).toBe('Receipt - Withdrawal of ARS 30,000')
    })
})

// TASK-25651: the share preview leads with the receipt's headline (receiptHeadlineAmount)
describe('receiptOgImageParams', () => {
    const pixSend = {
        ...baseTx,
        direction: 'send',
        status: 'completed',
        amount: 18.87,
        userName: 'Bruno Lima',
        currency: { amount: '1503.50', code: 'BRL' },
        extraDataForDrawer: { kind: 'OFFRAMP', isPix: true, transactionCardType: 'send' },
    } as unknown as TransactionDetails

    it('prints a Pix payout in reais, unformatted for the image to format', () => {
        expect(receiptOgImageParams(pixSend)).toEqual({
            type: 'send',
            isReceipt: true,
            username: 'Bruno Lima',
            amount: '1503.5',
            currency: 'BRL',
        })
    })

    it('keeps every other receipt in dollars', () => {
        const withdrawal = {
            ...baseTx,
            amount: 30,
            currency: { amount: '30000', code: 'ARS' },
            extraDataForDrawer: { kind: 'OFFRAMP', transactionCardType: 'bank_withdraw' },
        } as unknown as TransactionDetails
        expect(receiptOgImageParams(withdrawal)).toEqual(
            expect.objectContaining({ amount: '30', currency: 'USD', type: 'send' })
        )
    })

    it('leaves the amount out when there is none, and an address out of the name', () => {
        const params = receiptOgImageParams({
            ...baseTx,
            amount: 0,
            userName: '0xabc',
        } as unknown as TransactionDetails)
        expect(params.amount).toBeUndefined()
        expect(params.currency).toBeUndefined()
        expect(params.username).toBeUndefined()
    })

    it('gives a request receipt the request card', () => {
        const request = {
            ...baseTx,
            extraDataForDrawer: { transactionCardType: 'request' },
        } as unknown as TransactionDetails
        expect(receiptOgImageParams(request).type).toBe('request')
    })
})
