// The gate before the account is unlocked (design proposal, Dec 2026): Home during onboarding for a new user
// the gate applies to, per arm of the test, and the same user once the gate is passed. Built on the
// `home-checklist-new-user` case, so only `kycDepositGate` differs. /dev/kyc-gate lists the gate's own screens.
//
// Every person here is invented; no identifier is real (peanut-ui is a public repo).

import { DEMO_ADDRESS } from '@/constants/demo-data'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import { HOME_VERIFICATION_FIXTURES } from './home-verification'
import type { Fixture } from './types'

const BASE = HOME_VERIFICATION_FIXTURES['home-checklist-new-user']

/** The payment arm's one charge, as the API would make it: $10 to Peanut's own account. */
const PAYMENT_CHARGE = 'fixture-kyc-gate-payment'
const unpaid: KycGate = {
    required: true,
    mode: 'payment',
    requiredUsd: 10,
    depositedUsd: 0,
    paymentChargeId: PAYMENT_CHARGE,
}

const CASES: Record<string, { about: string; gate: KycGate; balance: string }> = {
    deposit: {
        about: 'deposit arm, nothing added: Add money comes first and says "$10 unlocks the account".',
        gate: { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0 },
        balance: '0',
    },
    'deposit-partly': {
        about: 'deposit arm, $6 of $10 added: the rows say how much is left.',
        gate: { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 6 },
        balance: '6',
    },
    'deposit-done': {
        about: 'deposit arm, $10 added: the list is back to its default order and the ID check starts.',
        gate: { required: false, passed: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 10 },
        balance: '10',
    },
    payment: {
        about: 'payment arm, not paid, nothing in the balance: the ID row says "After a one-time $10 payment".',
        gate: unpaid,
        balance: '0',
    },
    'payment-funded': {
        about: 'payment arm, not paid, $25 in the balance: the checkout also offers the one tap from the balance.',
        gate: unpaid,
        balance: '25',
    },
    'payment-done': {
        about: 'payment arm, paid: the ID check starts.',
        gate: { required: false, passed: true, mode: 'payment', requiredUsd: 10, depositedUsd: 0 },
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
                // no deposit under way: the drawer and the checkout show the address, not a wait
                [`GET /rhino/status/${DEMO_ADDRESS}`]: { status: 'not_started' },
                'GET /users/me': {
                    ...(BASE.responses?.['GET /users/me'] as Record<string, unknown>),
                    kycDepositGate: c.gate,
                },
            },
        },
    ])
)
