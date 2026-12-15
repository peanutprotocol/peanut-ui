import { formatAmountNumber } from '@/utils/currency'

/**
 * The gate before the account is unlocked (design proposal, Dec 2026; extends the deposit hotfix ui#4636 /
 * api#2582). The API decides it, from the residence declared at sign-up, and reports it on GET /users/me as
 * `kycDepositGate`; its ID-check routes refuse while it applies. Two arms of one 50/50 test: `deposit` asks the
 * person to add money that stays theirs, `payment` asks for a one-time payment to Peanut. The API assigns the
 * arm; the app only draws what it is told.
 */
export type KycGateMode = 'deposit' | 'payment'

export interface KycGate {
    /** the gate applies now: the ID check does not start */
    required: boolean
    /** the person went through the gate (the deposit arrived, or the payment was made); absent on the hotfix API */
    passed?: boolean
    /** absent on the hotfix API, which only knows the deposit */
    mode?: KycGateMode
    requiredUsd: number
    /** lifetime completed deposits, in dollars */
    depositedUsd: number
    /**
     * payment arm: the one charge the API made for this person, payable to Peanut's own account. Its
     * pay-a-request screen is the checkout.
     */
    paymentChargeId?: string
}

export const kycGateMode = (gate: KycGate): KycGateMode => gate.mode ?? 'deposit'

/** "$10", "$2.50": the app's one rounding rule (design.md, amounts). */
export const formatGateUsd = (usd: number): string => `$${formatAmountNumber(usd)}`

/** What is left to add in the deposit arm, never below zero, to the cent. */
export const gateUsdLeft = (gate: KycGate): number =>
    Math.max(0, Math.round((gate.requiredUsd - gate.depositedUsd) * 100) / 100)
