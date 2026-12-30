import { parseStaleFeeQuote, parseUsdPayoutRailFees } from '../usd-payout-rail-fees'

const TABLE = {
    currency: 'USD',
    minimumAfterFeeUsd: '1.00',
    rails: [
        { rail: 'ach', feeUsd: '0.00', railFeeUsd: '0.00', smallPayoutFeeUsd: '0.00', minimumUsd: '1.00' },
        { rail: 'ach_same_day', feeUsd: '0.00', railFeeUsd: '0.00', smallPayoutFeeUsd: '0.00', minimumUsd: '1.00' },
        { rail: 'wire', feeUsd: '20.00', railFeeUsd: '20.00', smallPayoutFeeUsd: '0.00', minimumUsd: '21.00' },
    ],
}

describe('parseUsdPayoutRailFees (PEANUT-UI-V2F)', () => {
    it('accepts a valid fee table', () => {
        expect(parseUsdPayoutRailFees(TABLE)).toEqual(TABLE)
    })

    it('reads a table from before the small payout fee as one without it', () => {
        const older = { ...TABLE, rails: TABLE.rails.map(({ smallPayoutFeeUsd: _absent, ...rail }) => rail) }
        expect(parseUsdPayoutRailFees(older)).toEqual(TABLE)
    })

    it('accepts an empty rail list', () => {
        expect(parseUsdPayoutRailFees({ ...TABLE, rails: [] })).toEqual({ ...TABLE, rails: [] })
    })

    it('keeps what the bank gets and the total when the backend priced a sum', () => {
        const priced = {
            ...TABLE,
            rails: [{ ...TABLE.rails[0], feeUsd: '1.50', bankReceivesUsd: '98.50', totalUsd: '100.00' }],
        }
        expect(parseUsdPayoutRailFees(priced)).toEqual(priced)
    })

    it('drops a rail this build does not know and keeps the rest', () => {
        const parsed = parseUsdPayoutRailFees({ ...TABLE, rails: [...TABLE.rails, { ...TABLE.rails[0], rail: 'rtp' }] })
        expect(parsed?.rails.map((rail) => rail.rail)).toEqual(['ach', 'ach_same_day', 'wire'])
    })

    it('keeps a schedule it can read, and the fees without one it cannot', () => {
        const schedule = {
            active: true,
            effectiveFrom: null,
            bps: 50,
            flatUsd: '0.00',
            sameDayUsd: '5.00',
            freeMonthlyUsd: '1000.00',
            freeRemainingUsd: '250.00',
        }
        expect(parseUsdPayoutRailFees({ ...TABLE, schedule })).toEqual({ ...TABLE, schedule })
        expect(parseUsdPayoutRailFees({ ...TABLE, schedule: { ...schedule, freeRemainingUsd: 250 } })).toEqual(TABLE)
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
        [
            'a bank amount that is not an amount',
            { ...TABLE, rails: [{ ...TABLE.rails[0], bankReceivesUsd: 98.5, totalUsd: '100.00' }] },
        ],
        ['a bank amount without its total', { ...TABLE, rails: [{ ...TABLE.rails[0], bankReceivesUsd: '98.50' }] }],
        ["a rail without the rail's own fee", { ...TABLE, rails: [{ ...TABLE.rails[0], railFeeUsd: undefined }] }],
        ['another currency', { ...TABLE, currency: 'EUR' }],
    ])('rejects %s', (_, body) => {
        expect(parseUsdPayoutRailFees(body)).toBeNull()
    })
})

describe('parseStaleFeeQuote (TASK-26216)', () => {
    const STALE = { error: 'x', code: 'FEE_QUOTE_STALE', feeUsd: '1.50', bankReceivesUsd: '100.00', totalUsd: '101.50' }

    it('reads the fresh numbers of a FEE_QUOTE_STALE refusal', () => {
        expect(parseStaleFeeQuote(STALE)).toEqual({ feeUsd: '1.50', bankReceivesUsd: '100.00', totalUsd: '101.50' })
    })

    it.each([
        ['another 409', { ...STALE, code: 'RAIL_PAUSED' }],
        ['a refusal without the numbers', { error: 'x', code: 'FEE_QUOTE_STALE' }],
        ['a malformed fee', { ...STALE, feeUsd: 1.5 }],
        ['no body', null],
    ])('is undefined for %s', (_, body) => {
        expect(parseStaleFeeQuote(body)).toBeUndefined()
    })
})
