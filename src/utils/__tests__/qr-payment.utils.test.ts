import { calculateSavingsInCents, hasCardMarkupComparison, markupToSavingsPercent } from '@/utils/qr-payment.utils'

describe('hasCardMarkupComparison', () => {
    it('compares against a card in ARS, where the tourist-rate gap is real', () => {
        expect(hasCardMarkupComparison('ARS')).toBe(true)
        expect(hasCardMarkupComparison('ars')).toBe(true)
    })

    // mono product/pricing.md row B-4: a foreign card that pays in BRL pays no IOF,
    // so Brazil gets no percentage and no card comparison.
    it('never compares against a card in BRL', () => {
        expect(hasCardMarkupComparison('BRL')).toBe(false)
        expect(hasCardMarkupComparison('brl')).toBe(false)
    })

    it('has no comparison without a currency', () => {
        expect(hasCardMarkupComparison(undefined)).toBe(false)
        expect(hasCardMarkupComparison(null)).toBe(false)
    })
})

describe('calculateSavingsInCents', () => {
    it('returns the USD difference vs paying by card at the tourist rate', () => {
        // 100,000 ARS at Peanut 1725.12 = $57.97; at Visa tourist 1545.12 = $64.72.
        // markup = 1725.12 / 1545.12 - 1 ≈ 0.116496 -> $57.97 * 0.116496 = $6.75 (675 cents).
        const markup = 1725.12 / 1545.12 - 1
        expect(calculateSavingsInCents('57.97', markup)).toBe(675)
    })

    it('returns 0 for missing, zero, negative, or non-finite inputs', () => {
        expect(calculateSavingsInCents(null, 0.1)).toBe(0)
        expect(calculateSavingsInCents('50', null)).toBe(0)
        expect(calculateSavingsInCents('50', 0)).toBe(0)
        expect(calculateSavingsInCents('50', -0.05)).toBe(0)
        expect(calculateSavingsInCents('0', 0.1)).toBe(0)
        expect(calculateSavingsInCents('not-a-number', 0.1)).toBe(0)
        expect(calculateSavingsInCents('50', Number.POSITIVE_INFINITY)).toBe(0)
    })
})

describe('markupToSavingsPercent', () => {
    it('uses the card cost as the denominator: markup / (1 + markup)', () => {
        // Card costs $120 vs Peanut $100 -> markup = 20%, saving = $20 / $120 = 16.67% -> 17%.
        expect(markupToSavingsPercent(0.2)).toBe(17)
        // Peanut 1725.12 vs Visa tourist 1545.12 -> markup = 11.65%, saving = 10.43% -> 10%.
        expect(markupToSavingsPercent(1725.12 / 1545.12 - 1)).toBe(10)
        // Card costs $125 vs Peanut $100 -> markup = 25%, saving = $25 / $125 = 20%.
        expect(markupToSavingsPercent(0.25)).toBe(20)
    })

    it('returns 0 when there is no positive saving', () => {
        expect(markupToSavingsPercent(null)).toBe(0)
        expect(markupToSavingsPercent(undefined)).toBe(0)
        expect(markupToSavingsPercent(0)).toBe(0)
        expect(markupToSavingsPercent(-0.1)).toBe(0)
        expect(markupToSavingsPercent(Number.NaN)).toBe(0)
    })
})
