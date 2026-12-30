import { sameDayExtraText, usdFeePartsText } from '../fee-text'
import { usdPayoutSpeedOptions, type UsdRailFees } from '../usd-payout-speed'

const table = (rails: Record<string, string>, schedule?: Partial<UsdRailFees['schedule']>): UsdRailFees => ({
    minimumAfterFeeUsd: '1.00',
    rails: Object.entries(rails).map(([rail, feeUsd]) => ({ rail, feeUsd })),
    schedule: schedule && { active: true, bps: 30, flatUsd: '0.00', freeRemainingUsd: '0.00', ...schedule },
})
const partsOf = (fees: UsdRailFees, amountUsd: number) =>
    usdPayoutSpeedOptions({ fees, amountUsd }).map(({ feeParts }) => feeParts && usdFeePartsText(feeParts))

describe('what a USD fee is made of', () => {
    const RAILS = { ach: '0.30', ach_same_day: '5.30', wire: '20.30' }

    it('is the percentage, and what the speed adds', () => {
        expect(partsOf(table(RAILS, {}), 100)).toEqual(['0.3%', '0.3% + $5', '0.3% + $20'])
    })

    it('counts the rounding of a small amount as the percentage', () => {
        // 0.3% of $25 is 7.5 cents, charged as 8
        expect(partsOf(table({ ach: '0.08', ach_same_day: '5.08', wire: '20.08' }, {}), 25)).toEqual([
            '0.3%',
            '0.3% + $5',
            '0.3% + $20',
        ])
    })

    it('puts a fixed part of the payout fee with the rest', () => {
        expect(partsOf(table({ ach: '1.30' }, { flatUsd: '1.00' }), 100)).toEqual(['0.3% + $1'])
    })

    it.each([
        ['the fee is off', table(RAILS)],
        ['it has not started', table(RAILS, { active: false })],
        ['the free month covers the amount', table(RAILS, { freeRemainingUsd: '100.00' })],
    ])('has nothing to explain while %s', (_, fees) => {
        expect(partsOf(fees, 100)).toEqual([undefined, undefined, undefined])
    })

    it('names what same day adds, to the cent', () => {
        const [ach, sameDay] = usdPayoutSpeedOptions({ fees: table(RAILS, {}), amountUsd: 100 })
        expect(sameDayExtraText(ach, sameDay)).toBe('+$5')
        expect(sameDayExtraText(sameDay, ach)).toBeNull()
        expect(sameDayExtraText({ ...ach, feeUsd: null }, sameDay)).toBeNull()
        expect(sameDayExtraText(ach, undefined)).toBeNull()
    })
})
