// The gate before the first ID check (design proposal, Dec 2026): Home during onboarding for a new user the
// gate applies to, per variant of the A/B test, and the same user once the gate is passed. Built on the
// `home-checklist-new-user` case, so only `kycDepositGate` differs. /dev/kyc-gate lists the gate's own screens.
//
// Every person here is invented; no identifier is real (peanut-ui is a public repo).

import type { KycGate } from '@/features/paperwork-verification/kycGate'
import { HOME_VERIFICATION_FIXTURES } from './home-verification'
import type { Fixture } from './types'

const BASE = HOME_VERIFICATION_FIXTURES['home-checklist-new-user']

const CASES: Record<string, { about: string; gate: KycGate; balance: string }> = {
    deposit: {
        about: 'variant B, nothing added: Add money comes first and says "$10 opens the ID check".',
        gate: { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 },
        balance: '0',
    },
    'deposit-partly': {
        about: 'variant B, $6 of $10 added: both rows say how much is left.',
        gate: { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 6 },
        balance: '6',
    },
    'deposit-done': {
        about: 'variant B, $10 added: the list is back to its default order and the ID check starts.',
        gate: { required: false, mode: 'deposit', requiredUsd: 10, depositedUsd: 10 },
        balance: '10',
    },
    fee: {
        about: 'variant A, fee not paid: the ID row says "One-time $10 fee first".',
        gate: { required: true, mode: 'fee', requiredUsd: 10, depositedUsd: 0 },
        balance: '0',
    },
}

export const KYC_GATE_FIXTURES: Record<string, Fixture> = Object.fromEntries(
    Object.entries(CASES).map(([name, c]): [string, Fixture] => [
        `home-checklist-kyc-gate-${name}`,
        {
            ...BASE,
            balance: c.balance,
            about: `Home during onboarding with the ID check gate, ${c.about}`,
            responses: {
                ...BASE.responses,
                'GET /users/me': {
                    ...(BASE.responses?.['GET /users/me'] as Record<string, unknown>),
                    kycDepositGate: c.gate,
                },
            },
        },
    ])
)
