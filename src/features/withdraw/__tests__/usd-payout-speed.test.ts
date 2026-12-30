import {
    DEFAULT_USD_PAYOUT_SPEED,
    effectiveUsdPayoutSpeed,
    usdAmountReceived,
    usdAmountToReceive,
    usdPayoutSpeedOptions,
    type UsdRailFees,
} from '../usd-payout-speed'

const FEES = {
    minimumAfterFeeUsd: '1.00',
    rails: [
        { rail: 'ach', feeUsd: '0.00' },
        { rail: 'ach_same_day', feeUsd: '0.00' },
        { rail: 'wire', feeUsd: '20.00' },
    ],
}

describe('usdPayoutSpeedOptions — the fee comes from the backend table, never the app', () => {
    it('offers standard ACH (the default), same-day ACH and a wire at the table fee, in that order', () => {
        expect(DEFAULT_USD_PAYOUT_SPEED).toBe('ach')
        expect(usdPayoutSpeedOptions({ fees: FEES, amountUsd: 100 })).toEqual([
            { speed: 'ach', feeUsd: '0.00', minimumUsd: '1.00', hasPayoutFee: false, block: null },
            { speed: 'ach_same_day', feeUsd: '0.00', minimumUsd: '1.00', hasPayoutFee: false, block: null },
            { speed: 'wire', feeUsd: '20.00', minimumUsd: '21.00', hasPayoutFee: false, block: null },
        ])
    })

    it('uses whatever fee the table states', () => {
        const options = usdPayoutSpeedOptions({
            fees: { ...FEES, rails: [{ rail: 'wire', feeUsd: '15.00' }] },
            amountUsd: 100,
        })
        expect(options.find((option) => option.speed === 'wire')).toMatchObject({
            feeUsd: '15.00',
            minimumUsd: '16.00',
        })
    })

    it('blocks a wire under the fee plus the minimum, at the boundary', () => {
        const at = (amountUsd: number) =>
            usdPayoutSpeedOptions({ fees: FEES, amountUsd }).find((option) => option.speed === 'wire')!.block
        expect(at(20.99)).toBe('belowMinimum')
        expect(at(21)).toBeNull()
        expect(at(Number.NaN)).toBe('belowMinimum')
    })

    it('blocks same-day ACH under its $5 fee plus the minimum, and leaves standard ACH open', () => {
        const at = (amountUsd: number) =>
            usdPayoutSpeedOptions({
                fees: {
                    minimumAfterFeeUsd: '1.00',
                    rails: [
                        { rail: 'ach', feeUsd: '0.00' },
                        { rail: 'ach_same_day', feeUsd: '5.00' },
                    ],
                },
                amountUsd,
            }).map(({ speed, minimumUsd, block }) => [speed, minimumUsd, block])
        expect(at(5.99)).toEqual([
            ['ach', '1.00', null],
            ['ach_same_day', '6.00', 'belowMinimum'],
        ])
        expect(at(6)[1]).toEqual(['ach_same_day', '6.00', null])
    })

    it('with a payout fee, passes on what the bank receives and blocks any speed under its fee', () => {
        const fees = {
            minimumAfterFeeUsd: '1.00',
            rails: [
                { rail: 'ach', feeUsd: '1.01', bankReceivesUsd: '0.49' },
                { rail: 'wire', feeUsd: '21.01', bankReceivesUsd: '0.00' },
            ],
        }
        const options = usdPayoutSpeedOptions({ fees, amountUsd: 1.5 })
        expect(options[0]).toEqual({
            speed: 'ach',
            feeUsd: '1.01',
            bankReceivesUsd: '0.49',
            minimumUsd: '2.01',
            hasPayoutFee: true,
            block: 'belowMinimum',
        })
        expect(options[1].block).toBe('belowMinimum')
        expect(usdPayoutSpeedOptions({ fees, amountUsd: 2.01 })[0].block).toBeNull()
    })

    it('states a minimum that still covers the fee once the fee is priced for it', () => {
        const schedule = { active: true, bps: 50, flatUsd: '0.00', freeRemainingUsd: '0.00' }
        const at = (amountUsd: number, feeUsd: string, free = '0.00') =>
            usdPayoutSpeedOptions({
                fees: {
                    minimumAfterFeeUsd: '1.00',
                    rails: [{ rail: 'wire', feeUsd }],
                    schedule: { ...schedule, freeRemainingUsd: free },
                },
                amountUsd,
            }).find((option) => option.speed === 'wire')!

        // $10 quotes $20.05; $21.05 would cost $20.11 and leave the bank $0.94
        expect(at(10, '20.05')).toMatchObject({ minimumUsd: '21.11', block: 'belowMinimum' })
        // the fee on $21.11 is $20.11, so the stated minimum goes through
        expect(at(21.11, '20.11')).toMatchObject({ minimumUsd: '21.11', block: null })
        // the free month covers it
        expect(at(10, '20.00', '1000.00').minimumUsd).toBe('21.00')
        // only part of it is free
        expect(at(10, '20.00', '15.00').minimumUsd).toBe('21.03')
    })

    it("tells the payout fee apart from the wire's own fee", () => {
        const schedule = { active: true, bps: 30, flatUsd: '0.00', freeRemainingUsd: '0.00' }
        const table = (fees: string[], more = {}) => ({
            minimumAfterFeeUsd: '1.00',
            rails: ['ach', 'ach_same_day', 'wire'].map((rail, i) => ({ rail, feeUsd: fees[i] })),
            ...more,
        })
        const charged = (fees: ReturnType<typeof table>) =>
            usdPayoutSpeedOptions({ fees, amountUsd: 100 }).map(({ hasPayoutFee }) => hasPayoutFee)

        expect(charged(table(['0.00', '0.00', '20.00']))).toEqual([false, false, false])
        // announced and not started
        const announced = { schedule: { ...schedule, active: false } }
        expect(charged(table(['0.00', '0.00', '20.00'], announced))).toEqual([false, false, false])
        expect(charged(table(['0.30', '5.30', '20.30'], { schedule }))).toEqual([true, true, true])
        // a same-day fee with no percentage
        const noPercent = { schedule: { ...schedule, bps: 0 } }
        expect(charged(table(['0.00', '5.00', '20.00'], noPercent))).toEqual([false, true, false])
        // the backend refused the wire's old fee, and the table is not read again yet
        expect(charged(table(['0.00', '0.00', '20.30'], { isFromRefusal: true }))).toEqual([false, false, true])
    })

    it('states the same-day minimum of the API: $6.02 at 0.30% and $5', () => {
        const at = (amountUsd: number, feeUsd: string) =>
            usdPayoutSpeedOptions({
                fees: {
                    minimumAfterFeeUsd: '1.00',
                    rails: [{ rail: 'ach_same_day', feeUsd }],
                    schedule: { active: true, bps: 30, flatUsd: '0.00', freeRemainingUsd: '0.00' },
                },
                amountUsd,
            })[1]
        expect(at(5, '5.02')).toMatchObject({ minimumUsd: '6.02', block: 'belowMinimum' })
        expect(at(6.01, '5.02')).toMatchObject({ minimumUsd: '6.02', block: 'belowMinimum' })
        expect(at(6.02, '5.02')).toMatchObject({ minimumUsd: '6.02', block: null })
        expect(at(1000, '8.00')).toMatchObject({ minimumUsd: '6.02', block: null })
    })

    it('blocks an amount whose fixed fee leaves the bank too little, and states one that works', () => {
        const at = (amountUsd: number, feeUsd: string, bankReceivesUsd: string) =>
            usdPayoutSpeedOptions({
                fees: {
                    minimumAfterFeeUsd: '1.00',
                    rails: [{ rail: 'ach', feeUsd, bankReceivesUsd }],
                    schedule: { active: true, bps: 50, flatUsd: '1.00', freeRemainingUsd: '1.50' },
                },
                amountUsd,
            })[0]

        expect(at(1.6, '1.00', '0.60')).toMatchObject({ minimumUsd: '2.00', block: 'belowMinimum' })
        expect(at(2, '1.00', '1.00').block).toBeNull()
        expect(at(1.5, '0.00', '1.50').block).toBeNull()
    })

    it("blocks a wire the account cannot take, per the provider's answer, and never an ACH speed", () => {
        const options = usdPayoutSpeedOptions({ fees: FEES, amountUsd: 0.5, supportedRails: ['ach'] })
        expect(options.map((option) => [option.speed, option.block])).toEqual([
            ['ach', null],
            ['ach_same_day', null],
            ['wire', 'accountCannotTake'],
        ])
    })

    it('with no fee table (an older backend, a failed read) offers standard ACH alone, at an unknown fee', () => {
        expect(usdPayoutSpeedOptions({ fees: null, amountUsd: 100 })).toEqual([
            { speed: 'ach', feeUsd: null, minimumUsd: '1.00', hasPayoutFee: false, block: null },
        ])
    })
})

describe('effectiveUsdPayoutSpeed', () => {
    it('falls back to standard ACH when the wire asked for cannot be picked', () => {
        expect(effectiveUsdPayoutSpeed(usdPayoutSpeedOptions({ fees: FEES, amountUsd: 10 }), 'wire')).toBe('ach')
    })

    it('keeps a wire or same-day ACH that can be picked', () => {
        const options = usdPayoutSpeedOptions({ fees: FEES, amountUsd: 50 })
        expect(effectiveUsdPayoutSpeed(options, 'wire')).toBe('wire')
        expect(effectiveUsdPayoutSpeed(options, 'ach_same_day')).toBe('ach_same_day')
    })

    it('falls back when the speed is not offered at all', () => {
        const options = usdPayoutSpeedOptions({ fees: null, amountUsd: 50 })
        expect(effectiveUsdPayoutSpeed(options, 'wire')).toBe('ach')
        expect(effectiveUsdPayoutSpeed(options, 'ach_same_day')).toBe('ach')
    })
})

describe('usdAmountReceived', () => {
    it('is the amount less the fee, to the cent', () => {
        expect(usdAmountReceived(50, '20.00')).toBe('30.00')
        expect(usdAmountReceived(100.1, '20.00')).toBe('80.10')
        expect(usdAmountReceived(50, '0.00')).toBe('50.00')
    })

    it('never goes below zero', () => {
        expect(usdAmountReceived(10, '20.00')).toBe('0.00')
    })
})

describe('usdAmountToReceive', () => {
    const BPS = 30
    // the API's rounding: the percentage to the nearest cent, half a cent up
    const feeCents = (amountCents: number, railCents: number) => railCents + Math.round((amountCents * BPS) / 10_000)
    const tableFor = (amountCents: number): UsdRailFees => ({
        minimumAfterFeeUsd: '1.00',
        rails: [
            { rail: 'ach', feeUsd: (feeCents(amountCents, 0) / 100).toFixed(2) },
            { rail: 'ach_same_day', feeUsd: (feeCents(amountCents, 500) / 100).toFixed(2) },
            { rail: 'wire', feeUsd: (feeCents(amountCents, 2000) / 100).toFixed(2) },
        ],
        schedule: { active: true, bps: BPS, flatUsd: '0.00', freeRemainingUsd: '0.00' },
    })

    it.each([
        ['ach', '100.3'],
        ['ach_same_day', '105.32'],
        ['wire', '120.36'],
    ] as const)('%s: $100 at the bank takes $%s', (speed, total) => {
        expect(usdAmountToReceive({ fees: tableFor(10_000), speed, amountUsd: 100, receivedUsd: 100 })).toBe(total)
    })

    it.each([
        ['ach', 0],
        ['ach_same_day', 500],
        ['wire', 2000],
    ] as const)('%s: reaches every sum to the cent, with the least total', (speed, railCents) => {
        const targets = Array.from({ length: 6000 }, (_, i) => 100 + i * 7).concat([9_999_999, 40_000_001])
        const wrong = targets.filter((target) => {
            const amountUsd = target / 100
            const total = usdAmountToReceive({ fees: tableFor(target), speed, amountUsd, receivedUsd: amountUsd })
            const totalCents = Math.round(Number(total) * 100)
            const receivedFor = (cents: number) => cents - feeCents(cents, railCents)
            return receivedFor(totalCents) !== target || receivedFor(totalCents - 1) >= target
        })
        expect(wrong).toEqual([])
    })

    it('counts the free part of the month and a fixed part', () => {
        const fees: UsdRailFees = {
            minimumAfterFeeUsd: '1.00',
            rails: [{ rail: 'ach', feeUsd: '1.30' }],
            schedule: { active: true, bps: 50, flatUsd: '1.00', freeRemainingUsd: '40.00' },
        }
        const total = Number(usdAmountToReceive({ fees, speed: 'ach', amountUsd: 100, receivedUsd: 100 }))
        expect(Math.round(total * 100) - 100 - Math.round((total * 100 - 4000) * 0.005)).toBe(10_000)
        // inside the free part nothing is charged
        expect(usdAmountToReceive({ fees, speed: 'ach', amountUsd: 100, receivedUsd: 30 })).toBe('30')
    })

    it('has no answer for a speed the table does not list', () => {
        expect(usdAmountToReceive({ fees: null, speed: 'ach', amountUsd: 100, receivedUsd: 100 })).toBeNull()
    })
})
