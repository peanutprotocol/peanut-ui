import type { TransactionIntentStatus } from '@/constants/api-enums.generated'
import { formatAmountNumber } from '@/utils/currency'

/**
 * The gate before the account is unlocked (Dec 2026). The API decides it, from the residence declared at sign-up,
 * and reports it on GET /users/me as `kycDepositGate`; its ID-check routes refuse while it applies. Two arms of
 * one 50/50 test: `deposit` asks the person to add money that stays theirs, `payment` asks for a one-time payment
 * to Peanut. The API assigns the arm; the app only draws what it is told.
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
    /** deposit arm: the person may also pay the whole amount by card, at no fee to them; absent = crypto only */
    cardOffered?: boolean
    /**
     * payment arm: the one charge the API made for this person, payable to Peanut's own account. Its
     * pay-a-request screen is the checkout.
     */
    chargeId?: string
    /** payment arm: settled USD received on the user's gate charge */
    paidUsd?: number
    /** payment arm: current settlement state of the gate charge */
    paymentStatus?: TransactionIntentStatus
}

export const kycGateMode = (gate: KycGate): KycGateMode => gate.mode ?? 'deposit'

/** "$10", "$2.50": the app's one rounding rule (design.md, amounts). */
export const formatGateUsd = (usd: number): string => `$${formatAmountNumber(usd)}`

/**
 * The gate's amount in a sentence. "10 USD" where the card is offered: those residences also write pesos as "$", and
 * the card is charged in US dollars.
 */
export const formatGateAmount = (gate: KycGate, usd: number): string =>
    gate.cardOffered ? `${formatAmountNumber(usd)} USD` : formatGateUsd(usd)

/** What is left to add in the deposit arm, never below zero, to the cent. */
export const gateUsdLeft = (gate: KycGate): number =>
    Math.max(0, Math.round((gate.requiredUsd - gate.depositedUsd) * 100) / 100)

/** What is left on the payment arm after a short settlement, never below zero, to the cent. */
export const gatePaymentLeft = (gate: KycGate): number =>
    Math.max(0, Math.round((gate.requiredUsd - (gate.paidUsd ?? 0)) * 100) / 100)
