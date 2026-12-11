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

    it('uses liveCardRate directly and ignores cardRateGapPct when present (local bill mode)', () => {
        const res = calculateTouristPaymentComparison({
            amount: 100_000,
            mode: 'local',
            peanutRate: 1725.12,
            cardFxFeePct: 0,
            cardRateGapPct: 10,
            liveCardRate: 1545.12,
        })

        expect(res.valid).toBe(true)
        expect(res.cardEffectiveRate).toBeCloseTo(1545.12, 4)
        expect(res.peanutUsdCost).toBeCloseTo(100_000 / 1725.12, 4)
        expect(res.cardUsdCost).toBeCloseTo(100_000 / 1545.12, 4)
        expect(res.usdDifference).toBeCloseTo(res.cardUsdCost - res.peanutUsdCost, 4)
        expect(res.effectiveSavingsPct).toBeCloseTo(((res.cardUsdCost - res.peanutUsdCost) / res.cardUsdCost) * 100, 4)
    })

    it('applies issuer cardFxFeePct on top of liveCardRate in USD-budget mode', () => {
        const res = calculateTouristPaymentComparison({
            amount: 1000,
            mode: 'usd',
            peanutRate: 1700,
            cardFxFeePct: 3,
            cardRateGapPct: 5,
            liveCardRate: 1545,
        })

        // cardEffectiveRate = 1545 / 1.03 = 1500
        expect(res.valid).toBe(true)
        expect(res.cardEffectiveRate).toBeCloseTo(1500, 4)
        expect(res.peanutLocalAmount).toBeCloseTo(1_700_000, 2)
        expect(res.cardLocalAmount).toBeCloseTo(1_500_000, 2)
        expect(res.localDifference).toBeCloseTo(200_000, 2)
        // Buying 1,700,000 ARS at 1500 ARS/USD costs $1,133.33 -> +$133.33 extra (11.76% saved vs card)
        expect(res.usdDifference).toBeCloseTo(1_700_000 / 1500 - 1000, 2)
        expect(res.effectiveSavingsPct).toBeCloseTo((200 / 1700) * 100, 4)
    })

    it('returns negative differences when liveCardRate beats peanutRate', () => {
        const usdBudget = calculateTouristPaymentComparison({
            amount: 1000,
            mode: 'usd',
            peanutRate: 1500,
            cardFxFeePct: 0,
            cardRateGapPct: 0,
            liveCardRate: 1600,
        })

        expect(usdBudget.valid).toBe(true)
        expect(usdBudget.localDifference).toBeCloseTo(-100_000, 2)
        expect(usdBudget.usdDifference).toBeCloseTo(1_500_000 / 1600 - 1000, 4)
        expect(usdBudget.usdDifference).toBeLessThan(0)

        const localBill = calculateTouristPaymentComparison({
            amount: 160_000,
            mode: 'local',
            peanutRate: 1500,
            cardFxFeePct: 0,
            cardRateGapPct: 0,
            liveCardRate: 1600,
        })

        expect(localBill.valid).toBe(true)
        expect(localBill.peanutUsdCost).toBeCloseTo(160_000 / 1500, 4)
        expect(localBill.cardUsdCost).toBeCloseTo(100, 4)
        expect(localBill.usdDifference).toBeCloseTo(100 - 160_000 / 1500, 4)
        expect(localBill.usdDifference).toBeLessThan(0)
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
