import { parseRequestPayAmounts } from '../request-pay-amounts'

const BANK_RAIL = {
    kind: 'bank',
    railId: 'bridge.sepa_eu',
    country: 'DE',
    reference: 'ABC123',
    payerAmount: {
        amount: '92.10',
        currency: 'EUR',
        isEstimate: true,
        rate: { asOf: null, from: 'USD', to: 'EUR', rate: '0.921', source: 'bridge' },
    },
}
const PEANUT_RAIL = { kind: 'peanut_balance', payerAmount: { amount: '100.00', currency: 'USD', isEstimate: false } }
const BODY = {
    requestCurrency: 'USD',
    requestAmount: '100.00',
    remainingAmount: '100.00',
    rails: [PEANUT_RAIL, BANK_RAIL],
}

describe('parseRequestPayAmounts (PEANUT-UI-V2V)', () => {
    it('accepts a valid answer', () => {
        expect(parseRequestPayAmounts(BODY)).toEqual(BODY)
    })

    it('accepts an open-amount request with no rails', () => {
        const body = { requestCurrency: 'USD', requestAmount: null, remainingAmount: null, rails: [] }
        expect(parseRequestPayAmounts(body)).toEqual(body)
    })

    it('reads an absent remainingAmount, from an older API, as null', () => {
        expect(parseRequestPayAmounts({ requestCurrency: 'EUR', requestAmount: '100.00', rails: [] })).toEqual({
            requestCurrency: 'EUR',
            requestAmount: '100.00',
            remainingAmount: null,
            rails: [],
        })
    })

    it('drops a rail kind this build does not know and keeps the rest', () => {
        const parsed = parseRequestPayAmounts({ ...BODY, rails: [...BODY.rails, { ...PEANUT_RAIL, kind: 'card' }] })
        expect(parsed?.rails.map((rail) => rail.kind)).toEqual(['peanut_balance', 'bank'])
    })

    it.each([
        ['an empty object', {}],
        ['null', null],
        ['an array', [BODY]],
        ['a body without rails', { requestCurrency: 'USD', requestAmount: null, remainingAmount: null }],
        ['rails that are not an array', { ...BODY, rails: { kind: 'bank' } }],
        ['a numeric request amount', { ...BODY, requestAmount: 100 }],
        ['a rail that is not an object', { ...BODY, rails: ['bank'] }],
        ['a rail without a payer amount', { ...BODY, rails: [{ kind: 'bank' }] }],
        [
            'a numeric payer amount',
            { ...BODY, rails: [{ ...PEANUT_RAIL, payerAmount: { ...PEANUT_RAIL.payerAmount, amount: 100 } }] },
        ],
        [
            'a rate that is not an object',
            { ...BODY, rails: [{ ...BANK_RAIL, payerAmount: { ...BANK_RAIL.payerAmount, rate: '0.92' } }] },
        ],
        ['a numeric rail id', { ...BODY, rails: [{ ...BANK_RAIL, railId: 7 }] }],
    ])('rejects %s', (_, body) => {
        expect(parseRequestPayAmounts(body)).toBeNull()
    })
})
