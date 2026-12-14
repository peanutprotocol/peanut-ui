/**
 * The deposit before the first ID check (temporary): the API decides, from the residence declared at sign-up and
 * lifetime deposits, and reports it on GET /users/me as `kycDepositGate` (peanut-api-ts src/kyc/deposit-gate.ts).
 * Its ID-check routes answer 428 DEPOSIT_REQUIRED while it applies.
 */
export interface KycDepositGate {
    required: boolean
    requiredUsd: number
    depositedUsd: number
}

export const DEPOSIT_REQUIRED = 'DEPOSIT_REQUIRED'

/** Whole dollars without cents ("$10"), anything else with two ("$2.50"). */
export const formatGateUsd = (usd: number): string => `$${Number.isInteger(usd) ? usd : usd.toFixed(2)}`

/** What is left to add, never below zero, rounded to cents. */
export const gateUsdLeft = (gate: KycDepositGate): number =>
    Math.max(0, Math.round((gate.requiredUsd - gate.depositedUsd) * 100) / 100)
