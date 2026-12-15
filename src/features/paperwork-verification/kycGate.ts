import { formatAmountNumber } from '@/utils/currency'

/**
 * The gate before the first ID check (design proposal, Dec 2026; extends the deposit hotfix ui#4636 / api#2582).
 * The API decides it and reports it on GET /users/me as `kycDepositGate`; its ID-check routes refuse while it
 * applies. Two variants of one A/B test: `deposit` asks the person to add money that stays theirs, `fee` asks for
 * a one-time payment to Peanut. The API assigns the variant; the app only draws what it is told.
 */
export type KycGateMode = 'deposit' | 'fee'

export interface KycGate {
    required: boolean
    /** absent on the hotfix API, which only knows the deposit */
    mode?: KycGateMode
    requiredUsd: number
    /** deposit: lifetime completed deposits. fee: what was paid toward the fee (0 until it is paid). */
    depositedUsd: number
}

export const kycGateMode = (gate: KycGate): KycGateMode => gate.mode ?? 'deposit'

/** "$10", "$2.50": the app's one rounding rule (design.md, amounts). */
export const formatGateUsd = (usd: number): string => `$${formatAmountNumber(usd)}`

/** What is left to add, never below zero, to the cent. */
export const gateUsdLeft = (gate: KycGate): number =>
    Math.max(0, Math.round((gate.requiredUsd - gate.depositedUsd) * 100) / 100)

/** How full the bar is, 0 to 100. */
export const gatePercent = (gate: KycGate): number =>
    gate.requiredUsd > 0 ? Math.min(100, Math.max(0, (gate.depositedUsd / gate.requiredUsd) * 100)) : 0
