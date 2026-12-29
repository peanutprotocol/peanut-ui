import type { KycGate } from '@/features/paperwork-verification/kycGate'

/** One reviewable state of the gate: which screen, with what the API would report. */
export type KycGatePreviewState = {
    name: string
    /** `flow` is the real /verify container (its button opens the drawer or the checkout); the others are one screen */
    screen: 'flow' | 'checkout' | 'unlocked'
    gate: KycGate
}

const deposit = (depositedUsd: number): KycGate => ({
    required: depositedUsd < 10,
    passed: depositedUsd >= 10,
    mode: 'deposit',
    requiredUsd: 10,
    depositedUsd,
})
const payment = (paid: boolean): KycGate => ({
    required: !paid,
    passed: paid,
    mode: 'payment',
    requiredUsd: 10,
    depositedUsd: 0,
    chargeId: 'fixture-kyc-gate-payment',
})

export const KYC_GATE_PREVIEW_STATES: Record<string, KycGatePreviewState> = {
    deposit: { name: 'Deposit arm: the splash', screen: 'flow', gate: deposit(0) },
    'deposit-partly': { name: 'Deposit arm: $6 of $10 added', screen: 'flow', gate: deposit(6) },
    'deposit-unlocked': { name: 'Deposit arm: unlocked', screen: 'unlocked', gate: deposit(10) },
    'deposit-card': {
        name: 'Deposit arm: card offered beside crypto',
        screen: 'flow',
        gate: { ...deposit(0), cardOffered: true },
    },
    payment: { name: 'Payment arm: the splash', screen: 'flow', gate: payment(false) },
    'payment-checkout': { name: 'Payment arm: the checkout', screen: 'checkout', gate: payment(false) },
    'payment-unlocked': { name: 'Payment arm: unlocked', screen: 'unlocked', gate: payment(true) },
}
