import { AccountType, type Account } from '@/interfaces/interfaces'
import { bankAmountCurrency, normalizeBankAmount, payoutAmounts } from '../bank-amount'

const account = (type: AccountType) => ({ id: 'a', type }) as unknown as Account

describe('bankAmountCurrency', () => {
    it.each([
        [AccountType.IBAN, 'eur'],
        [AccountType.GB, 'gbp'],
        [AccountType.CLABE, 'mxn'],
        [AccountType.CO_BANK_TRANSFER, 'cop'],
    ])('a %s account is typed in %s', (type, currency) => {
        expect(bankAmountCurrency(account(type))).toBe(currency)
    })

    it('a US account keeps USD: it pays 1:1 from USDC', () => {
        expect(bankAmountCurrency(account(AccountType.US))).toBeNull()
    })

    it('a Manteca account is not a Bridge payout', () => {
        expect(bankAmountCurrency(account(AccountType.MANTECA))).toBeNull()
    })

    it('no account, no bank currency', () => {
        expect(bankAmountCurrency(null)).toBeNull()
    })
})

describe('normalizeBankAmount', () => {
    it.each([
        ['90', '90'],
        ['90.', '90'],
        ['.5', '0.5'],
        ['2,000.50', '2000.50'],
    ])('%s is sent as %s', (typed, sent) => {
        expect(normalizeBankAmount(typed)).toBe(sent)
    })

    it.each(['', '0', '0.', '.', '0.00', '1.234', 'abc', '1e3', '-5'])('%s is no amount', (typed) => {
        expect(normalizeBankAmount(typed)).toBeNull()
    })
})

// TASK-26382 (Hugo): the top amount is what the bank gets, whatever the user typed
describe('payoutAmounts', () => {
    it.each([
        ['eur', '2000', '€2,000'],
        ['gbp', '3.75', '£3.75'],
        ['mxn', '500', 'MX$500'],
        ['cop', '40000', 'Col$40,000'],
    ])('paid in %s: the bank amount leads, the dollars follow', (currency, amount, bank) => {
        expect(payoutAmounts('4.99', { currency, amount })).toEqual({ headline: bank, secondary: '$4.99' })
    })

    it('a dollar payout states what the bank gets alone, for a typed sum and for the whole balance', () => {
        expect(payoutAmounts('100.30', { currency: 'usd', amount: '100.00' })).toEqual({ headline: '$100' })
        expect(payoutAmounts('100', { currency: 'usd', amount: '99.70' })).toEqual({ headline: '$99.70' })
    })

    it('with no bank amount the dollars stand alone', () => {
        expect(payoutAmounts('50', { currency: 'eur' })).toEqual({ headline: '$50' })
    })
})
