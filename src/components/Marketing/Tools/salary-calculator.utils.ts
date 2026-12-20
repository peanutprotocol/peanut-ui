import { clampNumber } from './calculator.utils'

export type SalaryCorridor = 'ARS' | 'BRL' | 'EUR'

export interface FreelancerSalaryInput {
    /** Monthly gross USD payout from client/employer. */
    usdAmount: number
    /** Target payout/spending currency. */
    corridor: SalaryCorridor
    /** Indicative local currency units per 1 USD (e.g., 1400 ARS/USD, 5.8 BRL/USD, 0.92 EUR/USD). */
    peanutRate: number
    /** User-editable hypothetical alternative platform percentage fee (0 to 5%). Defaults to 0%. */
    otherPlatformFeePct: number
    /** User-editable hypothetical alternative platform flat fee per payout in USD ($0 to $50). Defaults to $0. */
    otherPlatformFlatFeeUsd: number
}

export interface FreelancerSalaryResult {
    valid: boolean
    usdAmount: number
    /** USD credited to Peanut balance (US ACH incoming has $0 Peanut fee). */
    peanutUsdKept: number
    /** Indicative local currency equivalent at Peanut's displayed rate. */
    peanutLocalAmount: number
    /** Hypothetical USD kept after user-entered platform percentage + flat fee. */
    otherUsdKept: number
    /** Hypothetical local currency equivalent after user-entered fees at the same rate. */
    otherLocalAmount: number
    /** Monthly USD fee saved in the user's hypothetical scenario. */
    monthlyUsdSaved: number
    /** Annual (12x monthly) USD fee saved in the user's hypothetical scenario. */
    annualUsdSaved: number
    /** Monthly local currency difference in the user's hypothetical scenario. */
    monthlyLocalSaved: number
    /** True when the user configured a non-zero alternative fee scenario. */
    hasComparisonFees: boolean
}

/**
 * Pure calculation for receiving a USD salary or contractor invoice via Peanut
 * ($0 Peanut incoming ACH fee) vs a user-configured hypothetical platform fee
 * scenario (% fee + flat USD fee per payout). Never hardcodes competitor fees.
 */
export function calculateFreelancerSalaryComparison(input: FreelancerSalaryInput): FreelancerSalaryResult {
    const usdAmount = Number.isFinite(input.usdAmount) && input.usdAmount > 0 ? input.usdAmount : 0
    const peanutRate = Number.isFinite(input.peanutRate) && input.peanutRate > 0 ? input.peanutRate : 0
    const feePct = clampNumber(input.otherPlatformFeePct, 0, 5)
    const flatFee = clampNumber(input.otherPlatformFlatFeeUsd, 0, 50)

    if (usdAmount <= 0 || peanutRate <= 0) {
        return {
            valid: false,
            usdAmount: 0,
            peanutUsdKept: 0,
            peanutLocalAmount: 0,
            otherUsdKept: 0,
            otherLocalAmount: 0,
            monthlyUsdSaved: 0,
            annualUsdSaved: 0,
            monthlyLocalSaved: 0,
            hasComparisonFees: feePct > 0 || flatFee > 0,
        }
    }

    const peanutUsdKept = usdAmount
    const peanutLocalAmount = peanutUsdKept * peanutRate

    const feeFromPct = usdAmount * (feePct / 100)
    const totalOtherFee = Math.min(usdAmount, feeFromPct + flatFee)
    const otherUsdKept = Math.max(0, usdAmount - totalOtherFee)
    const otherLocalAmount = otherUsdKept * peanutRate

    const monthlyUsdSaved = peanutUsdKept - otherUsdKept
    const annualUsdSaved = monthlyUsdSaved * 12
    const monthlyLocalSaved = peanutLocalAmount - otherLocalAmount

    return {
        valid: true,
        usdAmount,
        peanutUsdKept,
        peanutLocalAmount,
        otherUsdKept,
        otherLocalAmount,
        monthlyUsdSaved,
        annualUsdSaved,
        monthlyLocalSaved,
        hasComparisonFees: feePct > 0 || flatFee > 0,
    }
}
