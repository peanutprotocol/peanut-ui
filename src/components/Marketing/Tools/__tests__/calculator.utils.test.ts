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

    it('calculates exact same-purchase USD difference in USD-budget mode', () => {
        const res = calculateTouristPaymentComparison({
            amount: 1000,
            mode: 'usd',
            peanutRate: 1200,
            cardFxFeePct: 3,
            cardRateGapPct: 2,
        })

        // Card effective rate = 1200 * 0.98 / 1.03 = 1141.74757...
        // Buying 1,200,000 ARS by card costs 1,200,000 / 1141.74757... = $1,051.02 (+$51.02 extra).
        expect(res.valid).toBe(true)
        expect(res.peanutLocalAmount).toBeCloseTo(1_200_000, 2)
        expect(res.cardLocalAmount).toBeLessThan(res.peanutLocalAmount)
        expect(res.usdDifference).toBeCloseTo(1000 * (1.03 / 0.98 - 1), 2)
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
