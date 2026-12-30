import type { KycGate, KycGateChoice } from '@/features/paperwork-verification/kycGate'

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

const choice = (over: Partial<KycGateChoice> = {}): KycGate => ({
    required: true,
    mode: 'deposit',
    requiredUsd: 100,
    depositedUsd: over.deposit?.depositedUsd ?? 0,
    choice: {
        payment: { requiredUsd: 10, paidUsd: 0, status: 'open' },
        deposit: { requiredUsd: 100, depositedUsd: 0 },
        ...over,
    },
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
    choice: { name: 'The choice: pay or add money', screen: 'flow', gate: choice() },
    'choice-partly': {
        name: 'The choice: $60 of the $100 added',
        screen: 'flow',
        gate: choice({ deposit: { requiredUsd: 100, depositedUsd: 60 } }),
    },
    'choice-short': {
        name: 'The choice: $4 of the $10 paid',
        screen: 'flow',
        gate: choice({ payment: { requiredUsd: 10, paidUsd: 4, status: 'open' } }),
    },
    'choice-confirming': {
        name: 'The choice: the payment is on its way',
        screen: 'flow',
        gate: {
            ...choice({
                payment: { requiredUsd: 10, paidUsd: 0, status: 'confirming', chargeId: 'fixture-kyc-gate-payment' },
            }),
            mode: 'payment',
            requiredUsd: 10,
        },
    },
    'choice-deposit-unlocked': {
        name: 'The choice: $100 added, unlocked',
        screen: 'unlocked',
        gate: { required: false, passed: true, mode: 'deposit', requiredUsd: 100, depositedUsd: 100 },
    },
    'choice-review': {
        name: 'The choice: a payment support has to look at',
        screen: 'flow',
        gate: choice({ payment: { requiredUsd: 10, paidUsd: 0, status: 'review' } }),
    },
    'choice-deposit-only': {
        name: 'The choice: the payment is not offered',
        screen: 'flow',
        gate: choice({ payment: undefined }),
    },
    'payment-unlocked': { name: 'Payment arm: unlocked', screen: 'unlocked', gate: payment(true) },
}
