import type { KycGate } from '@/features/paperwork-verification/kycGate'

/** One reviewable state of the gate: which screen, with what the API would report. */
export type KycGatePreviewState = {
    name: string
    screen: 'gate' | 'verify-start'
    gate: KycGate
    dismiss?: 'link' | 'none'
}

const deposit = (depositedUsd: number): KycGate => ({
    required: depositedUsd < 10,
    mode: 'deposit',
    requiredUsd: 10,
    depositedUsd,
})
const fee = (paid: boolean): KycGate => ({ required: !paid, mode: 'fee', requiredUsd: 10, depositedUsd: paid ? 10 : 0 })

export const KYC_GATE_PREVIEW_STATES: Record<string, KycGatePreviewState> = {
    'fee-skippable': { name: 'A fee: splash with "Not now"', screen: 'gate', gate: fee(false), dismiss: 'link' },
    'fee-unskippable': { name: 'A fee: splash with no way past', screen: 'gate', gate: fee(false), dismiss: 'none' },
    'deposit-skippable': {
        name: 'B deposit: splash with "Not now"',
        screen: 'gate',
        gate: deposit(0),
        dismiss: 'link',
    },
    'deposit-unskippable': {
        name: 'B deposit: splash with no way past',
        screen: 'gate',
        gate: deposit(0),
        dismiss: 'none',
    },
    'deposit-partly': { name: 'B deposit: $6 of $10 added', screen: 'gate', gate: deposit(6), dismiss: 'link' },
    'deposit-done': { name: 'B deposit: $10 added, Verify start', screen: 'verify-start', gate: deposit(10) },
    'fee-done': { name: 'A fee: paid, Verify start', screen: 'verify-start', gate: fee(true) },
}
