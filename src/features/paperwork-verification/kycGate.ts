import type { TransactionIntentStatus } from '@/constants/api-enums.generated'
import { formatAmountNumber } from '@/utils/currency'

/**
 * The gate before the account is unlocked (Dec 2026). The API decides it, from the residence declared at sign-up,
 * and reports it on GET /users/me as `kycDepositGate`; its ID-check routes refuse while it applies. Two arms of
 * one 50/50 test: `deposit` asks the person to add money that stays theirs, `payment` asks for a one-time payment
 * to Peanut. The API assigns the arm, or sends `choice` and the person picks; the app only draws what it is told.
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
    /** payment arm: settled USD received on the user's gate charge; after a refused ID check, what can be asked back */
    paidUsd?: number
    /** payment arm: current settlement state of the gate charge */
    paymentStatus?: TransactionIntentStatus
    /** the person chooses between the two; the fields above are then what an app without the choice shows */
    choice?: KycGateChoice
}

export interface KycGateChoice {
    /** absent when the API does not offer the payment */
    payment?: {
        requiredUsd: number
        paidUsd: number
        /** `confirming`: money is on its way, ask for nothing. `review`: support has to look at a payment. */
        status: 'open' | 'confirming' | 'review'
        /** absent until the person picks the payment (services/unlock-payment.ts) */
        chargeId?: string
    }
    deposit: { requiredUsd: number; depositedUsd: number }
}

/** Whether the payment is one of the options. In review, or not offered, only the deposit opens the ID check. */
export const offersPayment = (choice: KycGateChoice | undefined): boolean =>
    !!choice?.payment && choice.payment.status !== 'review'

/** Money is on its way: ask for nothing until it is booked. */
export const isGatePaymentConfirming = (gate: KycGate): boolean =>
    gate.choice?.payment?.status === 'confirming' || gate.paymentStatus === 'PROCESSING'

export const kycGateMode = (gate: KycGate): KycGateMode => gate.mode ?? 'deposit'

/** "$10", "$2.50": the app's one rounding rule (design.md, amounts). */
export const formatGateUsd = (usd: number): string => `$${formatAmountNumber(usd)}`

/**
 * The gate's amount in a sentence. "10 USD" where the card is offered: those residences also write pesos as "$", and
 * the card is charged in US dollars.
 */
export const formatGateAmount = (gate: KycGate, usd: number): string =>
    gate.cardOffered ? `${formatAmountNumber(usd)} USD` : formatGateUsd(usd)

/** What is left of an amount, never below zero, to the cent. */
export const usdLeft = (requiredUsd: number, arrivedUsd: number): number =>
    Math.max(0, Math.round((requiredUsd - arrivedUsd) * 100) / 100)

/** What is left to add in the deposit arm. */
export const gateUsdLeft = (gate: KycGate): number => usdLeft(gate.requiredUsd, gate.depositedUsd)

/** What is left on the payment arm after a short settlement. */
export const gatePaymentLeft = (gate: KycGate): number => usdLeft(gate.requiredUsd, gate.paidUsd ?? 0)
