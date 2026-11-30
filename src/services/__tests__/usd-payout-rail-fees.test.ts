import { parseUsdPayoutRailFees } from '../usd-payout-rail-fees'

const TABLE = {
    currency: 'USD',
    minimumAfterFeeUsd: '1.00',
    rails: [
        { rail: 'ach', feeUsd: '0.00' },
        { rail: 'ach_same_day', feeUsd: '0.00' },
        { rail: 'wire', feeUsd: '20.00' },
    ],
}

describe('parseUsdPayoutRailFees (PEANUT-UI-V2F)', () => {
    it('accepts a valid fee table', () => {
        expect(parseUsdPayoutRailFees(TABLE)).toEqual(TABLE)
    })

    it('accepts an empty rail list', () => {
        expect(parseUsdPayoutRailFees({ ...TABLE, rails: [] })).toEqual({ ...TABLE, rails: [] })
    })

    it('drops a rail this build does not know and keeps the rest', () => {
        const parsed = parseUsdPayoutRailFees({ ...TABLE, rails: [...TABLE.rails, { rail: 'rtp', feeUsd: '1.00' }] })
        expect(parsed?.rails.map((rail) => rail.rail)).toEqual(['ach', 'ach_same_day', 'wire'])
    })

    it.each([
        ['an empty object', {}],
        ['null', null],
        ['an array', [TABLE]],
        ['a table without rails', { currency: 'USD', minimumAfterFeeUsd: '1.00' }],
        ['rails that are not an array', { ...TABLE, rails: { rail: 'wire', feeUsd: '20.00' } }],
        ['a rail with a numeric fee', { ...TABLE, rails: [{ rail: 'wire', feeUsd: 20 }] }],
        ['a rail without a name', { ...TABLE, rails: [{ feeUsd: '20.00' }] }],
        ['a rail that is not an object', { ...TABLE, rails: ['wire'] }],
        ['a numeric minimum', { ...TABLE, minimumAfterFeeUsd: 1 }],
        ['a fee that is not an amount', { ...TABLE, rails: [{ rail: 'wire', feeUsd: 'invalid' }] }],
        ['a negative fee', { ...TABLE, rails: [{ rail: 'wire', feeUsd: '-20.00' }] }],
        ['an empty fee', { ...TABLE, rails: [{ rail: 'wire', feeUsd: '' }] }],
        ['a minimum that is not an amount', { ...TABLE, minimumAfterFeeUsd: 'NaN' }],
        ['another currency', { ...TABLE, currency: 'EUR' }],
    ])('rejects %s', (_, body) => {
        expect(parseUsdPayoutRailFees(body)).toBeNull()
    })
})
