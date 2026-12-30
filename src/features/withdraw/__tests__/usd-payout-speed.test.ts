import {
    DEFAULT_USD_PAYOUT_SPEED,
    effectiveUsdPayoutSpeed,
    usdPayoutSpeedOptions,
    type UsdRailFees,
} from '../usd-payout-speed'

const rail = (name: string, feeUsd: string, railFeeUsd: string, minimumUsd: string) => ({
    rail: name,
    feeUsd,
    railFeeUsd,
    minimumUsd,
})
/** The table with no payout fee, before an amount is typed. */
const FEES: UsdRailFees = {
    minimumAfterFeeUsd: '1.00',
    rails: [
        rail('ach', '0.00', '0.00', '1.00'),
        rail('ach_same_day', '0.00', '0.00', '1.00'),
        rail('wire', '20.00', '20.00', '21.00'),
    ],
}
/** The table for $100 at the bank, with 0.3% and $5 for same day. */
const CHARGED: UsdRailFees = {
    minimumAfterFeeUsd: '1.00',
    rails: [
        { ...rail('ach', '0.30', '0.00', '1.00'), bankReceivesUsd: '100.00', totalUsd: '100.30' },
        { ...rail('ach_same_day', '5.30', '5.00', '6.00'), bankReceivesUsd: '100.00', totalUsd: '105.30' },
        { ...rail('wire', '20.30', '20.00', '21.00'), bankReceivesUsd: '100.00', totalUsd: '120.30' },
    ],
    schedule: { active: true, bps: 30, flatUsd: '0.00' },
}

describe('usdPayoutSpeedOptions — every number comes from the backend table, never the app', () => {
    it('offers standard ACH (the default), same-day ACH and a wire, in that order, with no quote before an amount', () => {
        expect(DEFAULT_USD_PAYOUT_SPEED).toBe('ach')
        expect(usdPayoutSpeedOptions({ fees: FEES })).toEqual([
            { speed: 'ach', railFeeUsd: '0.00', minimumUsd: '1.00', hasPayoutFee: false, block: null },
            { speed: 'ach_same_day', railFeeUsd: '0.00', minimumUsd: '1.00', hasPayoutFee: false, block: null },
            { speed: 'wire', railFeeUsd: '20.00', minimumUsd: '21.00', hasPayoutFee: false, block: null },
        ])
    })

    it('passes on the fee, what the bank gets and the total of each speed', () => {
        expect(usdPayoutSpeedOptions({ fees: CHARGED }).map(({ quote }) => quote)).toEqual([
            { feeUsd: '0.30', bankReceivesUsd: '100.00', totalUsd: '100.30' },
            { feeUsd: '5.30', bankReceivesUsd: '100.00', totalUsd: '105.30' },
            { feeUsd: '20.30', bankReceivesUsd: '100.00', totalUsd: '120.30' },
        ])
    })

    it('blocks a speed that leaves the bank less than the minimum, and states the least it can send', () => {
        const at = (bankReceivesUsd: string) =>
            usdPayoutSpeedOptions({
                fees: { ...FEES, rails: [{ ...FEES.rails[2], bankReceivesUsd, totalUsd: '20.99' }] },
            }).find(({ speed }) => speed === 'wire')
        expect(at('0.99')).toMatchObject({ block: 'belowMinimum', minimumUsd: '21.00' })
        expect(at('1.00')?.block).toBeNull()
    })

    it('a free speed is never blocked by the minimum: the amount check says it', () => {
        const free = { ...FEES.rails[0], bankReceivesUsd: '0.50', totalUsd: '0.50' }
        expect(usdPayoutSpeedOptions({ fees: { ...FEES, rails: [free] } })[0].block).toBeNull()
    })

    it("tells the payout fee apart from the wire's own fee, and says what the fee is made of", () => {
        const parts = (fees: UsdRailFees) =>
            usdPayoutSpeedOptions({ fees }).map(({ hasPayoutFee, feeParts }) => [hasPayoutFee, feeParts])
        expect(parts(FEES)).toEqual([
            [false, undefined],
            [false, undefined],
            [false, undefined],
        ])
        expect(parts(CHARGED)).toEqual([
            [true, { percent: 0.3, fixedUsd: 0 }],
            [true, { percent: 0.3, fixedUsd: 5 }],
            [true, { percent: 0.3, fixedUsd: 20 }],
        ])
        // same day alone costs something: it is a new fee, the wire's $20 is not
        const sameDayOnly = {
            ...FEES,
            rails: [FEES.rails[0], rail('ach_same_day', '5.00', '5.00', '6.00'), FEES.rails[2]],
        }
        expect(parts(sameDayOnly).map(([charged]) => charged)).toEqual([false, true, false])
    })

    it('counts the part of a small payout with the fixed parts', () => {
        const small = { ...CHARGED.rails[0], feeUsd: '1.15', smallPayoutFeeUsd: '1.00' }
        const [ach] = usdPayoutSpeedOptions({ fees: { ...CHARGED, rails: [small] } })
        expect(ach.feeParts).toEqual({ percent: 0.3, fixedUsd: 1 })
    })

    it("blocks a wire the account cannot take, per the provider's answer, and never an ACH speed", () => {
        const options = usdPayoutSpeedOptions({ fees: FEES, supportedRails: ['ach'] })
        expect(options.map((option) => [option.speed, option.block])).toEqual([
            ['ach', null],
            ['ach_same_day', null],
            ['wire', 'accountCannotTake'],
        ])
    })

    it('with no fee table (a failed read) offers standard ACH alone, with no quote to confirm', () => {
        const [ach, ...rest] = usdPayoutSpeedOptions({ fees: null })
        expect(ach).toMatchObject({ speed: 'ach', block: null })
        expect(ach.quote).toBeUndefined()
        expect(rest).toEqual([])
    })
})

describe('effectiveUsdPayoutSpeed', () => {
    it('falls back to standard ACH when the wire asked for cannot be picked or is not offered', () => {
        const blocked = usdPayoutSpeedOptions({ fees: FEES, supportedRails: ['ach'] })
        expect(effectiveUsdPayoutSpeed(blocked, 'wire')).toBe('ach')
        expect(effectiveUsdPayoutSpeed(usdPayoutSpeedOptions({ fees: null }), 'ach_same_day')).toBe('ach')
    })

    it('keeps a wire or same-day ACH that can be picked', () => {
        const options = usdPayoutSpeedOptions({ fees: CHARGED })
        expect(effectiveUsdPayoutSpeed(options, 'wire')).toBe('wire')
        expect(effectiveUsdPayoutSpeed(options, 'ach_same_day')).toBe('ach_same_day')
    })
})
