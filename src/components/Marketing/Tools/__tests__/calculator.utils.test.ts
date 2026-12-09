import { calculateTouristPaymentComparison } from '../calculator.utils'

describe('calculateTouristPaymentComparison', () => {
    it('calculates USD cost difference for a local bill accurately', () => {
        const res = calculateTouristPaymentComparison({
            amount: 120_000,
            mode: 'local',
            peanutRate: 1200,
            cardFxFeePct: 3,
            cardRateGapPct: 0,
        })

        expect(res.valid).toBe(true)
        expect(res.peanutUsdCost).toBeCloseTo(100, 4)
        expect(res.cardUsdCost).toBeCloseTo(103, 4)
        expect(res.usdDifference).toBeCloseTo(3, 4)
        expect(res.effectiveSavingsPct).toBeCloseTo((3 / 103) * 100, 4)
    })

    it('calculates local currency delivered for a USD trip budget', () => {
        const res = calculateTouristPaymentComparison({
            amount: 1000,
            mode: 'usd',
            peanutRate: 5.8,
            cardFxFeePct: 3,
            cardRateGapPct: 1,
        })

        expect(res.valid).toBe(true)
        expect(res.peanutLocalAmount).toBeCloseTo(5800, 2)
        expect(res.cardLocalAmount).toBeLessThan(res.peanutLocalAmount)
        expect(res.usdDifference).toBeGreaterThan(0)
    })

    it('returns invalid result on zero or negative amounts', () => {
        const res = calculateTouristPaymentComparison({
            amount: 0,
            mode: 'usd',
            peanutRate: 1200,
            cardFxFeePct: 3,
            cardRateGapPct: 2,
        })

        expect(res.valid).toBe(false)
        expect(res.usdDifference).toBe(0)
    })
})
