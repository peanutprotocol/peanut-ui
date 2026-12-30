// The gate before the account is unlocked (design proposal, Dec 2026): Home during onboarding for a new user
// the gate applies to, per arm of the test, and the same user once the gate is passed. Built on the
// `home-checklist-new-user` case, so only `kycDepositGate` differs. /dev/kyc-gate lists the gate's own screens.
//
// Every person here is invented; no identifier is real (peanut-ui is a public repo).

import { DEMO_ADDRESS } from '@/constants/demo-data'
import { KYC_GATE_PREVIEW_STATES } from '@/dev/kyc-gate/states'
import type { KycGate } from '@/features/paperwork-verification/kycGate'
import { HOME_VERIFICATION_FIXTURES } from './home-verification'
import type { CardOrderProgress } from '@/services/kyc-card-step'
import type { Fixture } from './types'

const BASE = HOME_VERIFICATION_FIXTURES['home-checklist-new-user']

/** The payment arm's one charge, as the API would make it: $10 to Peanut's own account. */
const PAYMENT_CHARGE = 'fixture-kyc-gate-payment'
const unpaid: KycGate = {
    required: true,
    mode: 'payment',
    requiredUsd: 10,
    depositedUsd: 0,
    chargeId: PAYMENT_CHARGE,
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
    choice: {
        about: 'the person chooses: the ID row says "Pay or add money first" and opens the choice.',
        gate: KYC_GATE_PREVIEW_STATES.choice.gate,
        balance: '0',
    },
}

const CARD_ORDER = '/users/kyc-gate/card-order'
const cardGate: KycGate = { required: true, mode: 'deposit', requiredUsd: 10, depositedUsd: 0, cardOffered: true }

/**
 * Stands in for the provider's page, which a fixture never loads. A page of our own, because about:blank reports its
 * load while React inserts the frame and hears no events, and a data: page breaks scripts that read session storage.
 */
const EMPTY_PAGE = '/dev/empty-checkout.html'

/** The $10 by card. */
const cardFixture = (progress: CardOrderProgress, about: string): Fixture => ({
    ...BASE,
    route: '/verify?gate=card',
    balance: '0',
    about: `The gate's $10 by card, ${about}`,
    capture: { expectSelector: '[data-testid="kyc-gate-card"]' },
    responses: {
        ...BASE.responses,
        'GET /users/me': {
            ...(BASE.responses?.['GET /users/me'] as Record<string, unknown>),
            kycDepositGate: cardGate,
        },
        [`POST ${CARD_ORDER}`]: { provider: 'Crossmint', progress, checkoutUrl: EMPTY_PAGE },
        [`GET ${CARD_ORDER}`]: { progress },
    },
})

const CARD_FIXTURES: Record<string, Fixture> = {
    'kyc-gate-card-offered': {
        ...cardFixture('waiting', 'offered: the gate shows Pay by card first and crypto second.'),
        route: '/verify',
        capture: { expectSelector: '[data-testid="kyc-gate-pay-by-card"]' },
    },
    'kyc-gate-card-waiting': cardFixture('waiting', 'open: what is charged, what arrives, and who takes the card.'),
    'kyc-gate-card-declined': cardFixture('declined', 'declined: another card can be tried in the same checkout.'),
    'kyc-gate-card-processing': {
        ...cardFixture('processing', 'paid and being confirmed.'),
        isLoadingState: true,
    },
    'kyc-gate-card-arriving': {
        ...cardFixture('delivered', 'delivered: the balance and the gate have not caught up yet.'),
        isLoadingState: true,
    },
    'kyc-gate-card-unknown': cardFixture('unknown', 'ended without a word from the provider: support, not a refund.'),
    'kyc-gate-card-failed': cardFixture('failed', 'failed or refunded: crypto is the way on.'),
    'kyc-gate-card-unavailable': {
        ...cardFixture('waiting', 'not available: the daily cap, the switch or an unsponsored fee.'),
        rejects: { [`POST ${CARD_ORDER}`]: { status: 409, body: { code: 'card_step_unavailable' } } },
    },
}

const ME = (BASE.responses?.['GET /users/me'] ?? {}) as Record<string, unknown>

/** Rows as GET /users/history sends them: the API names the company account "Peanut", whoever holds it. */
const PEANUT = { identifier: 'Peanut', username: 'Peanut', type: 'SYSTEM', isUser: false }
const DEMO_USER = { identifier: 'demo', type: 'peanut-wallet', isUser: true, username: 'demo' }
const companyEntry = (charge: 'unlock' | 'bank_account', title: string, refund: boolean) => ({
    uuid: `fixture-${charge}${refund ? '-refund' : ''}`,
    type: 'TRANSACTION_INTENT',
    timestamp: new Date(refund ? '2026-12-21T15:00:00.000Z' : '2026-12-21T12:00:00.000Z'),
    amount: '10',
    chainId: '42161',
    tokenSymbol: 'USDC',
    status: 'COMPLETED',
    userRole: refund ? 'RECIPIENT' : 'SENDER',
    senderAccount: refund ? PEANUT : DEMO_USER,
    recipientAccount: refund ? DEMO_USER : PEANUT,
    memo: title,
    extraData: {
        kind: refund ? 'DIRECT_TRANSFER' : 'P2P_REQUEST_FULFILL',
        companyCharge: refund ? `${charge}_refund` : charge,
        usdAmount: '10',
    },
})

const CHOICE_FIXTURES: Record<string, Fixture> = Object.fromEntries(
    Object.keys(KYC_GATE_PREVIEW_STATES)
        .filter((id) => id.startsWith('choice'))
        .map((id): [string, Fixture] => [
            `kyc-gate-${id}`,
            {
                ...BASE,
                route: `/dev/kyc-gate?state=${id}`,
                about: `${KYC_GATE_PREVIEW_STATES[id].name}, before the ID check.`,
                responses: {
                    ...BASE.responses,
                    [`GET /rhino/status/${DEMO_ADDRESS}`]: { status: 'not_started' },
                    'POST /users/kyc-gate/unlock-payment': { chargeId: PAYMENT_CHARGE },
                    [`GET /request-charges/${PAYMENT_CHARGE}`]: {
                        uuid: PAYMENT_CHARGE,
                        status: id === 'choice-confirming' ? 'PROCESSING' : 'PENDING',
                        tokenAmount: '10',
                        settledAmount: null,
                        payments: [],
                        requestLink: { recipientAddress: DEMO_ADDRESS },
                    },
                },
                // the screen is the wait itself: its loader ends when the payment is booked
                ...(id === 'choice-confirming'
                    ? { isLoadingState: true as const, waitFor: '[data-testid="kyc-gate-confirming"]' }
                    : {}),
            },
        ])
)

export const KYC_GATE_FIXTURES: Record<string, Fixture> = {
    ...CHOICE_FIXTURES,
    ...CARD_FIXTURES,
    'activity-account-unlock': {
        ...BASE,
        route: '/history',
        about: 'the account unlock payment and its refund in Activity: the Peanut logo, no person and no profile.',
        responses: {
            ...BASE.responses,
            'GET /users/history': {
                entries: [
                    companyEntry('unlock', 'Account unlock refund', true),
                    companyEntry('unlock', 'Account unlock', false),
                ],
                hasMore: false,
            },
            // the two rows alone
            'GET /users/me': { ...ME, user: { ...(ME.user as object), badges: [] } },
        },
    },
    'activity-bank-account': {
        ...BASE,
        route: '/history',
        about: 'the payment for a bank account and its refund in Activity: the Peanut logo, no person and no profile.',
        responses: {
            ...BASE.responses,
            'GET /users/history': {
                entries: [
                    companyEntry('bank_account', 'Bank account refund', true),
                    companyEntry('bank_account', 'Bank account, 6 months', false),
                ],
                hasMore: false,
            },
            // the two rows alone
            'GET /users/me': { ...ME, user: { ...(ME.user as object), badges: [] } },
        },
    },
    ...Object.fromEntries(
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
    ),
}
