// The verification drawers (TASK-25133, spec section 5), one fixture per drawer state, named after
// the mock's case where one matches (projects/kyc-status-transparency/verification-mock-2026-11-27.html
// in mono). A drawer opens from the URL, so each fixture opens Home with its drawer already open.
//
// Every person here is invented; no identifier is real (peanut-ui is a public repo).

import { DEPOSIT_RAIL_POLICY } from '@/features/deposit-accounts/__fixtures__/railPolicy'
import type { DepositAccount } from '@/features/deposit-accounts/types'
import type { FeatureReportEntry } from '@/types/capabilities'
import type { Fixture } from './types'

type Entry = FeatureReportEntry
type Residence = 'AR' | 'BR' | 'DE'

const ON: Entry = { state: 'on' }
const READY: Entry = { state: 'ready' }
const NOT_HERE: Entry = { state: 'refused', reason: 'local_residence_unsupported', offered: false }
const SETTING_UP: Entry = { state: 'setting_up' }
const IN_REVIEW: Entry = { state: 'setting_up', inReview: true }
const REFUSED: Entry = { state: 'refused', reason: 'provider_rejected' }
const ADDRESS: Entry = { state: 'action_required', action: 'sumsub:address_of_residence' }
const VERIFY: Entry = { state: 'action_required', action: 'verify' }

const HOLDER = 'Lena Vogel'
export const usdAccount = {
    id: 'fixture-verification-usd',
    railId: 'bridge.ach_us',
    country: 'USA',
    currency: 'USD',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: DEPOSIT_RAIL_POLICY.ACH_US.sender },
    rules: DEPOSIT_RAIL_POLICY.ACH_US.rules,
    instructions: {
        accountHolderName: HOLDER,
        bankName: 'Fixture Bank',
        accountNumber: '0000000000000001',
        routingNumber: '000000001',
        paymentRails: ['ach_push'],
    },
} satisfies DepositAccount
export const eurAccount = {
    id: 'fixture-verification-eur',
    railId: 'bridge.sepa_eu',
    country: 'DEU',
    currency: 'EUR',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'user', sender: DEPOSIT_RAIL_POLICY.SEPA_EU.sender },
    rules: DEPOSIT_RAIL_POLICY.SEPA_EU.rules,
    instructions: { accountHolderName: HOLDER, iban: 'DE00 0000 0000 0000 0000 00', paymentRails: ['sepa'] },
} satisfies DepositAccount

export interface State {
    residence: Residence
    /** the bank accounts by currency; the rest read Not set up */
    bank?: Partial<Record<'USD' | 'EUR' | 'GBP' | 'MXN', Entry>>
    /** the local account of the residence */
    local?: Entry
    card?: Entry
    qr?: Entry
    held?: DepositAccount[]
    identity?: 'verified' | 'not_started' | 'failed'
}

/** Pix withdrawals and sends for every residence, Pix deposits only for a resident of Brazil (TASK-24947). */
function pixRoutes(residence: Residence, verified: boolean) {
    const route = (operation: 'deposit' | 'withdraw') => ({
        operation,
        method: 'PIX_BR',
        provider: 'avenia',
        state: verified ? 'ready' : 'action_required',
        ...(verified ? {} : { action: 'verify' }),
        candidates: [{ provider: 'avenia', state: verified ? 'ready' : 'action_required' }],
    })
    return residence === 'BR' ? [route('deposit'), route('withdraw')] : [route('withdraw')]
}

/** `/users/me` and `/users/deposit-accounts` for one state; every currency is stated, so no demo default leaks in. */
export function responses(state: State): Record<string, unknown> {
    const { residence } = state
    const identity = state.identity ?? 'verified'
    const verified = identity === 'verified'
    const bankDefault = verified ? READY : VERIFY
    const bank = { USD: bankDefault, EUR: bankDefault, GBP: bankDefault, MXN: bankDefault, ...state.bank }
    const localOf = (country: Residence) =>
        residence === country ? (state.local ?? (verified ? READY : VERIFY)) : NOT_HERE
    const ars = localOf('AR')
    const brl = localOf('BR')
    return {
        'GET /users/me': {
            residence: {
                verified: verified ? { country: residence, status: 'VERIFIED', updatedAt: null } : null,
                declared: verified
                    ? null
                    : { country: residence, status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
                secondaryDeclaredCountry: null,
            },
            identityVerification: identity === 'failed' ? { status: 'failed', canRetry: false } : { status: identity },
            capabilities: {
                routes: pixRoutes(residence, verified),
                features: {
                    qr: state.qr ?? (verified ? ON : VERIFY),
                    local: {
                        ...(residence === 'DE' ? NOT_HERE : ars === NOT_HERE ? brl : ars),
                        accounts: { ARS: ars, BRL: brl },
                    },
                    bank: {
                        ...(Object.values(bank).some((entry) => entry.state === 'on') ? ON : bankDefault),
                        accounts: bank,
                    },
                    card: state.card ?? (verified ? READY : VERIFY),
                },
            },
        },
        'GET /users/deposit-accounts': { depositAccounts: state.held ?? [], claimable: [], accountLimit: 2 },
    }
}

const fixture = (drawer: string, about: string, state: State, subject?: string): Fixture => ({
    route: `/home?verification=${drawer}${subject ? `&verificationFor=${subject}` : ''}`,
    about,
    responses: responses(state),
    capture: { expectSelector: '[role="dialog"][data-state="open"]' },
})

export const VERIFICATION_DRAWER_FIXTURES: Record<string, Fixture> = {
    'verification-accounts-all-working': fixture(
        'accounts',
        'Mock "Everything works": USD and EUR held (2 of 2), the other currencies on one line, ARS and the Pix key send Available.',
        {
            residence: 'AR',
            local: ON,
            bank: { USD: ON, EUR: ON, GBP: ON, MXN: ON },
            held: [usdAccount, eurAccount],
            card: ON,
        }
    ),
    'verification-accounts-nothing-set-up': fixture(
        'accounts',
        'Mock "Approved, QR only": nothing set up; USD, EUR and the other currencies each offer Set up.',
        { residence: 'AR', local: READY }
    ),
    'verification-accounts-waiting': fixture(
        'accounts',
        'Mock "Waiting on a provider": USD and EUR under review (inReview), nothing held yet.',
        { residence: 'DE', bank: { USD: IN_REVIEW, EUR: IN_REVIEW } }
    ),
    'verification-accounts-not-approved': fixture(
        'accounts',
        'Mock "A provider said no": USD and EUR not approved, each with Contact support, and the other ways to add money.',
        { residence: 'DE', bank: { USD: REFUSED, EUR: REFUSED } }
    ),
    'verification-accounts-address-needed': fixture(
        'accounts',
        'Mock "Proof of address needed": USD and EUR ask for a proof of address.',
        { residence: 'DE', bank: { USD: ADDRESS, EUR: ADDRESS } }
    ),
    'verification-accounts-euros-held': fixture(
        'accounts',
        'Mock "Dollars work, euros held": USD held and Available; EUR asks for a proof of address.',
        { residence: 'AR', local: ON, bank: { USD: ON, EUR: ADDRESS }, held: [usdAccount] }
    ),
    'verification-accounts-later-account': fixture(
        'accounts',
        'Mock "A later account, after onboarding": USD held; EUR under review.',
        { residence: 'AR', local: ON, bank: { USD: ON, EUR: IN_REVIEW }, held: [usdAccount] }
    ),
    'verification-accounts-brazil-pix': fixture(
        'accounts',
        'Mock "Brazil: Pix": BRL as a transfer, no "Send to a Pix key" row for a resident of Brazil.',
        { residence: 'BR', local: ON }
    ),
    'verification-accounts-before-id-check': fixture(
        'accounts',
        'Mock "New user": the Accounts drawer before the ID check opens after it.',
        { residence: 'DE', identity: 'not_started' }
    ),
    'verification-accounts-documents-refused': fixture(
        'accounts',
        'Mock "Documents not accepted": nothing can be set up; support is the one step.',
        { residence: 'DE', identity: 'failed' }
    ),
    'verification-account-getting-ready': fixture(
        'account',
        'One account, waiting, on an API without inReview: "Our provider is setting this up."',
        { residence: 'DE', bank: { USD: SETTING_UP, EUR: SETTING_UP } },
        'USD'
    ),
    'verification-account-under-review': fixture(
        'account',
        'Mock "Waiting on a provider", the USD drawer: "Our provider is reviewing the request."',
        { residence: 'DE', bank: { USD: IN_REVIEW, EUR: IN_REVIEW } },
        'USD'
    ),
    'verification-account-address-needed': fixture(
        'account',
        'Mock "Proof of address needed", the USD drawer: the step button and Not now.',
        { residence: 'DE', bank: { USD: ADDRESS, EUR: ADDRESS } },
        'USD'
    ),
    'verification-account-refused': fixture(
        'account',
        'Mock "A provider said no", the USD drawer: other ways to add money and Contact support.',
        { residence: 'DE', bank: { USD: REFUSED, EUR: REFUSED } },
        'USD'
    ),
    'verification-qr': fixture('qr', 'Mock "Approved, QR only": QR payments Available.', {
        residence: 'AR',
        local: READY,
    }),
    'verification-card-approved': fixture('card', 'Mock "Card approved": the Peanut Card Available.', {
        residence: 'AR',
        local: ON,
        card: ON,
    }),
    'verification-card-review': fixture('card', 'The card issuer reviews the card request: Under review.', {
        residence: 'DE',
        card: IN_REVIEW,
    }),
    'verification-card-refused': fixture('card', 'The card issuer did not approve the card.', {
        residence: 'DE',
        card: REFUSED,
    }),
    'verification-crypto': fixture('crypto', 'Crypto: always Available, no ID check and no approval.', {
        residence: 'DE',
    }),
    'verification-qr-before-id-check': fixture('qr', 'Mock "New user": QR payments open after the ID check.', {
        residence: 'DE',
        identity: 'not_started',
    }),
}
