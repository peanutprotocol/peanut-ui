import { calculateFreelancerSalaryComparison } from '../salary-calculator.utils'

describe('calculateFreelancerSalaryComparison', () => {
    it('returns full USD and indicative local amount with default 0% / $0 comparison fees', () => {
        const result = calculateFreelancerSalaryComparison({
            usdAmount: 3000,
            corridor: 'ARS',
            peanutRate: 1400,
            otherPlatformFeePct: 0,
            otherPlatformFlatFeeUsd: 0,
        })

        expect(result.valid).toBe(true)
        expect(result.peanutUsdKept).toBe(3000)
        expect(result.peanutLocalAmount).toBe(4_200_000)
        expect(result.monthlyUsdSaved).toBe(0)
        expect(result.annualUsdSaved).toBe(0)
        expect(result.hasComparisonFees).toBe(false)
    })

    it('computes monthly and annual USD + local savings when hypothetical platform fees are entered', () => {
        const result = calculateFreelancerSalaryComparison({
            usdAmount: 4000,
            corridor: 'EUR',
            peanutRate: 0.92,
            otherPlatformFeePct: 2,
            otherPlatformFlatFeeUsd: 15,
        })

        expect(result.valid).toBe(true)
        expect(result.hasComparisonFees).toBe(true)
        // 2% of 4000 = $80 + $15 flat = $95/month
        expect(result.monthlyUsdSaved).toBeCloseTo(95, 2)
        expect(result.annualUsdSaved).toBeCloseTo(1140, 2)
        expect(result.otherUsdKept).toBeCloseTo(3905, 2)
        expect(result.monthlyLocalSaved).toBeCloseTo(95 * 0.92, 2)
    })

    it('clamps extreme fees and rejects zero or non-finite inputs', () => {
        const invalid = calculateFreelancerSalaryComparison({
            usdAmount: 0,
            corridor: 'BRL',
            peanutRate: 5.8,
            otherPlatformFeePct: 2,
            otherPlatformFlatFeeUsd: 10,
        })
        expect(invalid.valid).toBe(false)

        const clamped = calculateFreelancerSalaryComparison({
            usdAmount: 1000,
            corridor: 'BRL',
            peanutRate: 5.5,
            otherPlatformFeePct: 99,
            otherPlatformFlatFeeUsd: 999,
        })
        // Clamped to 5% ($50) + $50 flat = $100 max
        expect(clamped.monthlyUsdSaved).toBeCloseTo(100, 2)
    })
})
