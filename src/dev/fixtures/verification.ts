// The verification drawers (TASK-25133, spec section 5), one fixture per drawer state, named after
// the mock's case where one matches (projects/kyc-status-transparency/verification-mock-2026-11-27.html
// in mono). A drawer opens from the URL, so each fixture opens Home with its drawer already open.
// The Verification screen (spec 4.3) has one fixture per mock case, from the same states.
//
// Every person here is invented; no identifier is real (peanut-ui is a public repo).

import {
    CLAIMABLE_EUR,
    CLAIMABLE_USD_PREVIEW,
    DEPOSIT_RAIL_POLICY,
} from '@/features/deposit-accounts/__fixtures__/railPolicy'
import type { DepositAccount } from '@/features/deposit-accounts/types'
import type { FeatureReportEntry } from '@/types/capabilities'
import type { Fixture } from './types'
import { VERIFICATION_HREF } from '@/features/verification/verificationRoutes'

type Entry = FeatureReportEntry
type Residence = 'AR' | 'BR' | 'DE'

const ON: Entry = { state: 'on' }
const READY: Entry = { state: 'ready' }
const NOT_HERE: Entry = { state: 'refused', reason: 'local_residence_unsupported', offered: false }
const SETTING_UP: Entry = { state: 'setting_up' }
const IN_REVIEW: Entry = { state: 'setting_up', inReview: true }
/** a week and more ago: a wait that started then is late, and its screen offers support */
const LONG_AGO = '2026-01-05T00:00:00.000Z'
const SETTING_UP_LATE: Entry = { ...SETTING_UP, since: LONG_AGO }
const REFUSED: Entry = { state: 'refused', reason: 'provider_rejected' }
const DUPLICATE: Entry = { state: 'refused', reason: 'duplicate_account' }
const BLOCKED: Entry = { state: 'refused', reason: 'verification_blocked' }
const ID_COUNTRY: Entry = { state: 'refused', reason: 'document_country_unsupported' }
const ADDRESS: Entry = { state: 'action_required', action: 'sumsub:address_of_residence' }
const BRIDGE_POA: Entry = { state: 'action_required', action: 'sumsub:proof_of_address' }
const VERIFY: Entry = { state: 'action_required', action: 'verify' }
/** A step the app names no screen for: the link reads "Continue". */
export const OTHER_STEP: Entry = { state: 'action_required', action: 'bridge-hosted:usd' }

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

/** A GBP account the provider holds for the user: the holder name is the provider's, not the user's. Invented. */
export const gbpAccount = {
    id: 'fixture-verification-gbp',
    railId: 'bridge.faster_payments_gb',
    country: 'GBR',
    currency: 'GBP',
    status: 'active',
    isPrimary: true,
    matching: { nameOnAccount: 'provider', sender: DEPOSIT_RAIL_POLICY.FASTER_PAYMENTS_GB.sender },
    rules: DEPOSIT_RAIL_POLICY.FASTER_PAYMENTS_GB.rules,
    instructions: {
        accountHolderName: 'Fixture Payments Ltd',
        bankName: 'Fixture Bank',
        accountNumber: '00000001',
        sortCode: '00-00-01',
        paymentRails: ['faster_payments'],
    },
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
    identity?: Identity
    /** the Pix routes are paused for everyone: a provider's outage, not the Brazil pause */
    pixPaused?: boolean
    /** an Avenia sub-account from an earlier Pix send; a resident of Brazil with BRL on has one anyway */
    aveniaAccount?: boolean
    /** at Manteca's monthly limit: the Manteca rail asks for proof of income (the cap nudge) */
    mantecaAtLimit?: boolean
    /** the corridors `GET /users/deposit-accounts` withholds, and why */
    unavailable?: Record<string, unknown>[]
    /** more of `GET /users/deposit-accounts`: the limit, the price of one more account, a paused one */
    accounts?: Record<string, unknown>
}

/** Manteca's ask at its monthly limit: a source-of-funds document, on the user's Manteca rail. */
const RAISE_MANTECA_LIMIT = {
    key: 'sumsub:source_of_funds',
    kind: 'sumsub',
    purpose: 'raise-manteca-limit',
    levelKey: 'source_of_funds',
}
const MANTECA_RAIL_AT_LIMIT = {
    id: 'manteca.bank_transfer_ar',
    provider: 'manteca',
    method: 'BANK_TRANSFER_AR',
    channel: 'bank',
    country: 'AR',
    currency: 'ARS',
    status: 'enabled',
    hintActions: [RAISE_MANTECA_LIMIT.key],
}

/** What `GET /users/limits` reads for each provider the user holds an account with. Invented amounts. */
const BRIDGE_LIMITS = { onRampPerTransaction: '100000', offRampPerTransaction: '100000', asset: 'USD' }
const MANTECA_ARS_LIMIT = {
    exchangeCountry: 'ARG',
    type: 'EXCHANGE',
    asset: 'ARS',
    yearlyLimit: '30000000',
    availableYearlyLimit: '27500000',
    monthlyLimit: '2500000',
    availableMonthlyLimit: '1840000',
}
const AVENIA_ROOM = {
    currency: 'BRL',
    deposit: { brlLeft: '98500.00', usdLeft: '18100.00', blocked: false },
    payout: { brlLeft: '104200.00', usdLeft: '19150.00', blocked: false },
}

/** A final rejection because the ID is on another Peanut account; Sumsub files most of them under its umbrella label too. */
export const DUPLICATE_IDENTITY = {
    status: 'failed',
    canRetry: false,
    rejectType: 'FINAL',
    rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
    reason: { code: 'duplicate_account' },
    // the API sends a line with every failed identity; the status drawer keys its Reason row on it
    actionMessage: 'Your documents are already on another Peanut account.',
}

/** The ID check as the mock's cases have it; a retake comes after approved documents. */
type Identity =
    | 'verified'
    | 'restart_pending'
    | 'not_started'
    | 'part_way'
    | 'processing'
    | 'processing_late'
    | 'retake'
    | 'failed'
    | 'duplicate'
const IDENTITY: Record<Identity, Record<string, unknown>> = {
    verified: { status: 'verified' },
    restart_pending: { status: 'verified', oneShot: true, restartPending: true, submittedAt: null },
    not_started: { status: 'not_started' },
    part_way: { status: 'action_required', notSubmitted: true },
    processing: { status: 'processing', reviewPending: true },
    processing_late: { status: 'processing', reviewPending: true, submittedAt: LONG_AGO },
    retake: { status: 'action_required', rejectLabels: ['SELFIE_MISMATCH'], rejectType: 'RETRY' },
    failed: { status: 'failed', canRetry: false },
    duplicate: DUPLICATE_IDENTITY,
}

/** The mock's three people. Invented: no name, address or document here is real. */
const PEOPLE: Record<Residence, { first: string; last: string; username: string; document: string; iso3: string }> = {
    AR: { first: 'Ana', last: 'Pérez', username: 'ana', document: 'ID_CARD', iso3: 'ARG' },
    DE: { first: 'Lena', last: 'Vogel', username: 'lena', document: 'PASSPORT', iso3: 'DEU' },
    BR: { first: 'Bruno', last: 'Lima', username: 'bruno', document: 'ID_CARD', iso3: 'BRA' },
}

/** Pix withdrawals and sends for every residence, Pix deposits only for a resident of Brazil (TASK-24947). */
function pixRoutes(residence: Residence, verified: boolean, paused = false) {
    const state = paused ? 'paused' : verified ? 'ready' : 'action_required'
    const route = (operation: 'deposit' | 'withdraw') => ({
        operation,
        method: 'PIX_BR',
        provider: 'avenia',
        state,
        ...(state === 'action_required' ? { action: 'verify' } : {}),
        ...(paused ? { reason: { code: 'provider_outage', userMessage: '' } } : {}),
        candidates: [{ provider: 'avenia', state }],
    })
    return residence === 'BR' ? [route('deposit'), route('withdraw')] : [route('withdraw')]
}

/** `/users/me` and `/users/deposit-accounts` for one state; every currency is stated, so no demo default leaks in. */
export function responses(state: State): Record<string, unknown> {
    const { residence } = state
    const identity = state.identity ?? 'verified'
    // what the documents opened: everything after approval, also while a selfie waits for a retake or an unsubmitted restart is open
    const verified = identity === 'verified' || identity === 'restart_pending' || identity === 'retake'
    const person = PEOPLE[residence]
    const bankDefault = verified ? READY : VERIFY
    const bank = { USD: bankDefault, EUR: bankDefault, GBP: bankDefault, MXN: bankDefault, ...state.bank }
    const localOf = (country: Residence) =>
        residence === country ? (state.local ?? (verified ? READY : VERIFY)) : NOT_HERE
    const ars = localOf('AR')
    const brl = localOf('BR')
    return {
        'GET /users/me': {
            user: {
                fullName: `${person.first} ${person.last}`,
                username: person.username,
                email: `${person.username}@example.com`,
            },
            residence: {
                verified: verified ? { country: residence, status: 'VERIFIED', updatedAt: null } : null,
                declared: verified
                    ? null
                    : { country: residence, status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
                secondaryDeclaredCountry: null,
            },
            identityVerification: IDENTITY[identity],
            capabilities: {
                routes: pixRoutes(residence, verified, state.pixPaused),
                ...(state.mantecaAtLimit && { rails: [MANTECA_RAIL_AT_LIMIT], nextActions: [RAISE_MANTECA_LIMIT] }),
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
        'GET /users/deposit-accounts': {
            depositAccounts: state.held ?? [],
            claimable: [],
            ...(state.unavailable && { unavailable: state.unavailable }),
            accountLimit: 2,
            ...state.accounts,
        },
        // a provider shows limits only where the user holds an account
        'GET /users/limits': {
            bridge: Object.values(bank).some((entry) => entry.state === 'on') ? BRIDGE_LIMITS : null,
            manteca:
                ars.state === 'on'
                    ? [state.mantecaAtLimit ? { ...MANTECA_ARS_LIMIT, availableMonthlyLimit: '0' } : MANTECA_ARS_LIMIT]
                    : null,
            avenia: state.aveniaAccount || brl.state === 'on' ? AVENIA_ROOM : null,
            unavailable: [],
        },
        // the documents' details exist once they were sent and approved
        'GET /users/kyc/details': {
            name: { first: person.first, last: person.last },
            ...(verified
                ? {
                      nationality: residence,
                      idNationality: residence,
                      document: { type: person.document, country: person.iso3 },
                  }
                : {}),
            stored: {},
            heldBySumsub: [],
        },
    }
}

const fixture = (drawer: string, about: string, state: State, subject?: string): Fixture => ({
    route: `/home?verification=${drawer}${subject ? `&verificationFor=${subject}` : ''}`,
    about,
    responses: responses(state),
    completeResponses: ['GET /users/kyc/details'],
    capture: { expectSelector: '[role="dialog"][data-state="open"]' },
})

/** The "Providers and limits" drawer, opened from the Accounts drawer. */
const providers = (about: string, state: State): Fixture => ({
    ...fixture('accounts', about, state),
    capture: {
        actions: [{ clickSelector: '[data-testid="verification-providers-link"]' }],
        expectSelector: '[data-testid="verification-providers-drawer"]',
    },
})

const screen = (about: string, state: State): Fixture => ({
    route: VERIFICATION_HREF,
    about,
    responses: responses(state),
    completeResponses: ['GET /users/kyc/details'],
    capture: { expectSelector: '[data-testid="verification-row-crypto"]' },
})

/** A standing account that worked and was closed: its details stay readable, and it reads Closed. */
const closedUsdAccount = { ...usdAccount, status: 'revoked' } satisfies DepositAccount
const closedEurAccount = { ...eurAccount, status: 'revoked' } satisfies DepositAccount

export const VERIFICATION_DRAWER_FIXTURES: Record<string, Fixture> = {
    'verification-accounts-closed': fixture(
        'accounts',
        'A held USD account that was closed reads Closed: the line says so, then Contact support and Add money with crypto; EUR is not set up.',
        { residence: 'DE', bank: { USD: ON }, held: [closedUsdAccount] }
    ),
    'verification-accounts-pix-paused': fixture(
        'accounts',
        'The Pix routes are paused by their provider: "Send to a Pix key" reads Paused.',
        { residence: 'AR', local: ON, pixPaused: true }
    ),
    'verification-accounts-all-working': fixture(
        'accounts',
        'Mock "Everything works": USD and EUR held (2 of 2), GBP, MXN and COP in the same list, each row opening the limit drawer, ARS and the Pix key send Available.',
        {
            residence: 'AR',
            local: ON,
            bank: { USD: ON, EUR: ON, GBP: ON, MXN: ON },
            held: [usdAccount, eurAccount],
            card: ON,
        }
    ),
    'verification-accounts-paid': fixture(
        'accounts',
        'One free account is open: each of the others names its price, and Set up goes on to the payment.',
        {
            residence: 'DE',
            bank: { EUR: ON, USD: ON },
            held: [eurAccount],
            accounts: {
                accountLimit: 1,
                accountsHeld: 1,
                extraAccounts: { offer: { priceUsd: 10, months: 6, left: 4 }, payments: [] },
                unavailable: [
                    {
                        railId: 'bridge.bank_transfer_co',
                        method: 'BANK_TRANSFER_CO',
                        country: 'CO',
                        currency: 'COP',
                        reason: 'not-offered',
                        cause: 'paused',
                    },
                ],
                claimable: [
                    CLAIMABLE_USD_PREVIEW,
                    { ...CLAIMABLE_USD_PREVIEW, railId: 'bridge.faster_payments_gb', currency: 'GBP' },
                    { ...CLAIMABLE_USD_PREVIEW, railId: 'bridge.spei_mx', currency: 'MXN' },
                ].map((terms) => ({ ...terms, blockedBy: 'account-limit', extra: true })),
            },
        }
    ),
    'verification-accounts-paused': fixture(
        'accounts',
        'The EUR account was not used, so it is paused: its row offers Switch it on.',
        {
            residence: 'DE',
            bank: { EUR: ON },
            accounts: {
                accountLimit: 1,
                accountsHeld: 0,
                unavailable: [
                    {
                        railId: 'bridge.bank_transfer_co',
                        method: 'BANK_TRANSFER_CO',
                        country: 'CO',
                        currency: 'COP',
                        reason: 'not-offered',
                        cause: 'paused',
                    },
                ],
                claimable: [
                    {
                        ...CLAIMABLE_EUR,
                        reopens: true,
                        paused: { since: '2026-08-01T14:05:00.000Z', reason: 'idle' },
                        closedUnusedAt: '2026-08-01T14:05:00.000Z',
                    },
                ],
            },
        }
    ),
    'verification-accounts-nothing-set-up': fixture(
        'accounts',
        'Mock "Approved, QR only": nothing set up; every currency of the list offers Set up.',
        { residence: 'AR', local: READY }
    ),
    'verification-accounts-waiting': fixture(
        'accounts',
        'Mock "Waiting on a provider": USD and EUR under review (inReview), nothing held yet, so the button adds money with crypto.',
        { residence: 'DE', bank: { USD: IN_REVIEW, EUR: IN_REVIEW } }
    ),
    'verification-accounts-not-approved': fixture(
        'accounts',
        'Mock "A provider said no": USD and EUR not approved: one line says why, then Contact support and Add money with crypto.',
        { residence: 'DE', bank: { USD: REFUSED, EUR: REFUSED } }
    ),
    'verification-accounts-one-refused': fixture(
        'accounts',
        'USD works and EUR was not approved: Contact support is the only button.',
        { residence: 'DE', bank: { USD: ON, EUR: REFUSED }, held: [usdAccount] }
    ),
    'verification-accounts-refused-and-step': fixture(
        'accounts',
        'USD not approved and EUR asks for a proof of address: the step leads, Contact support follows.',
        { residence: 'DE', bank: { USD: REFUSED, EUR: ADDRESS } }
    ),
    'verification-accounts-refused-and-review': fixture(
        'accounts',
        'USD not approved while EUR is under review: the reason names USD, then the review line.',
        { residence: 'DE', bank: { USD: REFUSED, EUR: IN_REVIEW } }
    ),
    'verification-accounts-refused-and-closed': fixture(
        'accounts',
        'USD closed and EUR not approved: one line each, by currency.',
        { residence: 'DE', bank: { USD: ON, EUR: REFUSED }, held: [closedUsdAccount] }
    ),
    'verification-accounts-one-closed': fixture(
        'accounts',
        'USD works and EUR was closed: Contact support is the only button.',
        { residence: 'DE', bank: { USD: ON, EUR: ON }, held: [usdAccount, closedEurAccount] }
    ),
    'verification-accounts-two-closed': fixture(
        'accounts',
        'USD and EUR were closed: one line for both, then Contact support and Add money with crypto.',
        { residence: 'DE', bank: { USD: ON, EUR: ON }, held: [closedUsdAccount, closedEurAccount] }
    ),
    'verification-accounts-duplicate': fixture(
        'accounts',
        'USD and EUR refused because the person has another Peanut account: the duplicate line, not the provider one.',
        { residence: 'DE', bank: { USD: DUPLICATE, EUR: DUPLICATE } }
    ),
    'verification-accounts-support-refusal': fixture(
        'accounts',
        'USD blocked and EUR refused for the ID country: one support line for both, not "Verification issue" or "Verify again".',
        { residence: 'DE', bank: { USD: BLOCKED, EUR: ID_COUNTRY } }
    ),
    'verification-accounts-ars-step': fixture(
        'accounts',
        'USD and EUR share a proof of address, on the button; ARS asks for its own step and keeps its link.',
        { residence: 'AR', local: OTHER_STEP, bank: { USD: ADDRESS, EUR: ADDRESS } }
    ),
    'verification-accounts-address-needed': fixture(
        'accounts',
        'Mock "Proof of address needed": USD and EUR ask for a proof of address.',
        { residence: 'DE', bank: { USD: ADDRESS, EUR: ADDRESS } }
    ),
    'verification-accounts-bridge-poa': fixture(
        'accounts',
        'All four bank accounts share one Bridge proof-of-address step: duplicate row links hide and one primary Add a proof of address CTA leads.',
        { residence: 'DE', bank: { USD: BRIDGE_POA, EUR: BRIDGE_POA, GBP: BRIDGE_POA, MXN: BRIDGE_POA } }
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
    'verification-accounts-documents-refused-duplicate': fixture(
        'accounts',
        'The ID is on another Peanut account: the duplicate message every screen shows, and support.',
        { residence: 'DE', identity: 'duplicate' }
    ),
    'verification-account-getting-ready': fixture(
        'account',
        'One account, waiting, on an API without inReview: "Our provider is setting this up."',
        { residence: 'DE', bank: { USD: SETTING_UP, EUR: SETTING_UP } },
        'USD'
    ),
    'verification-account-getting-ready-late': fixture(
        'account',
        'One account waiting for over a week: "This is taking longer than usual." and the link to support.',
        { residence: 'DE', bank: { USD: SETTING_UP_LATE, EUR: SETTING_UP } },
        'USD'
    ),
    'verification-account-under-review': fixture(
        'account',
        'Mock "Waiting on a provider", the USD drawer: "Our provider is reviewing the request." and Add money with crypto.',
        { residence: 'DE', bank: { USD: IN_REVIEW, EUR: IN_REVIEW } },
        'USD'
    ),
    'verification-account-under-review-late': fixture(
        'account',
        'The USD drawer after a week under review: "This is taking longer than usual.", Add money with crypto, and Contact support under it.',
        { residence: 'DE', bank: { USD: { ...IN_REVIEW, since: LONG_AGO }, EUR: IN_REVIEW } },
        'USD'
    ),
    'verification-account-address-needed': fixture(
        'account',
        'Mock "Proof of address needed", the USD drawer: the step button and Not now.',
        { residence: 'DE', bank: { USD: ADDRESS, EUR: ADDRESS } },
        'USD'
    ),
    // TASK-25643: our payment partner returns this user's deposits until they answer its request for
    // information. The API hides the held EUR account and pauses every corridor for this user alone.
    'verification-account-deposits-paused-request': fixture(
        'account',
        'A held EUR account while our payment partner waits for answers: Paused, withdrawals still work, Contact support.',
        {
            residence: 'DE',
            bank: { USD: ON, EUR: ON },
            unavailable: (
                [
                    ['ACH_US', 'US', 'USD'],
                    ['SEPA_EU', 'EU', 'EUR'],
                    ['FASTER_PAYMENTS_GB', 'GB', 'GBP'],
                    ['SPEI_MX', 'MX', 'MXN'],
                ] as const
            ).map(([method, country, currency]) => ({
                railId: `bridge.${method.toLowerCase()}`,
                method,
                country,
                currency,
                reason: 'not-offered',
                cause: 'paused',
                pauseReason: 'information-request',
            })),
        },
        'EUR'
    ),
    'verification-account-refused': fixture(
        'account',
        'Mock "A provider said no", the USD drawer: Contact support, then Add money with crypto.',
        { residence: 'DE', bank: { USD: REFUSED, EUR: REFUSED } },
        'USD'
    ),
    'verification-account-duplicate': fixture(
        'account',
        'The USD drawer when the person has another Peanut account: the duplicate line, then Contact support.',
        { residence: 'DE', bank: { USD: DUPLICATE, EUR: DUPLICATE } },
        'USD'
    ),
    'verification-qr-brazil': fixture(
        'qr',
        'QR payments for a resident of Brazil: the Limits section, BRL left this month for Pix in and out.',
        { residence: 'BR', local: ON }
    ),
    'verification-qr-argentina': fixture(
        'qr',
        'QR payments for a resident of Argentina: the Limits section, ARS left this month for everything at once.',
        { residence: 'AR', local: ON }
    ),
    'verification-qr': fixture('qr', 'Mock "Approved, QR only": QR payments Available.', {
        residence: 'AR',
        local: READY,
    }),
    // not `-card-approved`: the Verification screen of that mock case has the name, and would replace this one
    'verification-card-available': fixture(
        'card',
        'Mock "Card approved", the card drawer: the Peanut Card Available.',
        {
            residence: 'AR',
            local: ON,
            card: ON,
        }
    ),
    'verification-card-getting-ready': fixture('card', 'The card gets ready and nobody reviews: Getting ready.', {
        residence: 'DE',
        card: SETTING_UP,
    }),
    'verification-card-review': fixture('card', 'The card issuer reviews the card request: Under review.', {
        residence: 'DE',
        card: IN_REVIEW,
    }),
    'verification-card-refused': fixture('card', 'The card issuer did not approve the card.', {
        residence: 'DE',
        card: REFUSED,
    }),
    'verification-accounts-limit-help': {
        ...fixture(
            'accounts',
            'The "?" beside "My bank accounts": what the accounts are, which open account is in the user\'s name (USD) and which is held for them (GBP), and the limit of two.',
            {
                residence: 'AR',
                local: ON,
                bank: { USD: ON, EUR: ON, GBP: ON, MXN: ON },
                held: [usdAccount, gbpAccount],
                card: ON,
            }
        ),
        capture: {
            actions: [{ clickSelector: '[data-testid="verification-limit-help"]' }],
            expectSelector: '[data-testid="verification-limit-drawer"]',
        },
    },
    'verification-account-step': fixture(
        'account',
        'One account asks for a step that is not the proof of address: the button reads Continue.',
        { residence: 'DE', bank: { USD: OTHER_STEP, EUR: OTHER_STEP } },
        'USD'
    ),
    'verification-bank-before-id-check': fixture(
        'after-id-check',
        'Mock "New user": the bank row of Add money opens "Bank transfer", after the ID check.',
        { residence: 'DE', identity: 'not_started' },
        'bank'
    ),
    'verification-accounts-usd-approved': fixture(
        'accounts',
        'The provider approved USD and no standing account exists yet: USD reads Available with Set up, and the Accounts pill reads Available.',
        { residence: 'DE', bank: { USD: ON } }
    ),
    'verification-providers-bridge': providers(
        'Providers and limits for a user with Bridge accounts only: no total limit is known for Bridge, so no box.',
        { residence: 'DE', bank: { USD: ON, EUR: ON }, held: [usdAccount, eurAccount] }
    ),
    'verification-providers-brazil': providers(
        'Providers and limits for a resident of Brazil: BRL left this month under Avenia, for Pix in and out.',
        { residence: 'BR', local: ON }
    ),
    'verification-providers-argentina': providers(
        'Providers and limits for a resident of Argentina: ARS left this month under Manteca, for everything at once.',
        { residence: 'AR', local: ON }
    ),
    'verification-providers-manteca-at-limit': {
        ...providers(
            'At Manteca\'s monthly limit: Manteca\'s info drawer offers "Increase limits", as the old limits page did.',
            {
                residence: 'AR',
                local: ON,
                mantecaAtLimit: true,
            }
        ),
        capture: {
            actions: [
                { clickSelector: '[data-testid="verification-providers-link"]' },
                { clickSelector: '[data-testid="verification-providers-drawer"] [data-provider="manteca-ar"]' },
                { reveal: '[data-testid="cap-nudge-verify"]' },
                // the first scroll can run while the drawer slides in and stop anywhere; this one starts from rest
                { reveal: '[data-testid="cap-nudge-verify"]' },
            ],
            expectSelector: '[data-testid="cap-nudge-verify"]',
        },
    },
    'verification-providers-all': providers(
        'Providers and limits with Bridge accounts, the ARS transfer and an earlier Pix send: Manteca and Avenia each show their box.',
        {
            residence: 'AR',
            local: ON,
            bank: { USD: ON, EUR: ON, GBP: ON, MXN: ON },
            held: [usdAccount, eurAccount],
            aveniaAccount: true,
        }
    ),
    'verification-crypto': fixture('crypto', 'Crypto: always Available, no ID check and no approval.', {
        residence: 'DE',
    }),
    'verification-qr-before-id-check': fixture('qr', 'Mock "New user": QR payments open after the ID check.', {
        residence: 'DE',
        identity: 'not_started',
    }),
}

/**
 * The bank hub behind the Add money bank row, for a resident of Germany with a working USD account: the
 * ARS and BRL transfers and the MXN account are not offered there, so they stay listed, last, as Not
 * available (design.md "rows the user cannot act on").
 */
export const VERIFICATION_HUB_FIXTURES: Record<string, Fixture> = {
    'verification-hub-not-available': (() => {
        const base = responses({
            residence: 'DE',
            bank: { USD: ON, MXN: { state: 'ready', offered: false } },
            held: [usdAccount],
        })
        const me = base['GET /users/me'] as { capabilities: Record<string, unknown> }
        const rail = (method: string, country: string, currency: string) => ({
            id: `bridge.${method.toLowerCase()}`,
            provider: 'bridge',
            method,
            channel: 'bank',
            country,
            currency,
            status: 'enabled',
        })
        return {
            route: '/add-money?method=bank',
            about: 'The bank hub with USD held and Available; MXN, ARS and BRL are not offered here and read Not available.',
            responses: {
                ...base,
                // the hub lists a corridor the backend answered for: the rails, and MXN withheld for the residence
                'GET /users/me': {
                    ...me,
                    capabilities: {
                        ...me.capabilities,
                        rails: [
                            rail('ACH_US', 'US', 'USD'),
                            rail('SEPA_EU', 'EU', 'EUR'),
                            rail('FASTER_PAYMENTS_GB', 'GB', 'GBP'),
                        ],
                    },
                },
                'GET /users/deposit-accounts': {
                    depositAccounts: [usdAccount],
                    claimable: [],
                    unavailable: [
                        {
                            railId: 'bridge.spei_mx',
                            method: 'SPEI_MX',
                            country: 'MX',
                            currency: 'MXN',
                            reason: 'not-offered',
                            cause: 'residence-restricted',
                        },
                    ],
                    accountLimit: 2,
                },
            },
            completeResponses: ['GET /users/kyc/details'],
            capture: { expectSelector: '[data-testid="other-ways"]' },
        }
    })(),
}

/** Questions answered, left at the ID photo (smoke test of 30 Nov, TASK-25133). */
const questionsAnswered: Fixture = {
    ...screen('Questions answered, left at the ID photo: two steps done, the photo next, Continue.', {
        residence: 'DE',
        identity: 'not_started',
    }),
    responses: {
        ...responses({ residence: 'DE', identity: 'not_started' }),
        'GET /users/kyc/plan': {
            available: true,
            activeAttemptId: 'fixture-verification-attempt',
            flow: 'verify-once',
            needs: [],
        },
        // nothing sent yet, so the tap resumes /verify at the ID photo
        'GET /users/kyc/profile': {
            identity: {
                verificationId: 'fixture-verification-identity',
                applicantId: null,
                canonicalStatus: 'NOT_STARTED',
                status: 'pending',
            },
            attempts: [],
        },
        'GET /users/kyc/questions': {
            available: true,
            attemptId: 'fixture-verification-attempt',
            residence: 'DE',
            steps: [{ id: 'birth', features: ['base'], fields: [], answered: true }],
            firstUnanswered: null,
            progress: { done: 1, total: 1 },
        },
    },
}

/** The Verification screen in each of the mock's 16 cases, named `verification-<case>`. */
export const VERIFICATION_SCREEN_FIXTURES: Record<string, Fixture> = {
    'verification-all-working': screen('Mock "Everything works": every payment method Available.', {
        residence: 'AR',
        local: ON,
        bank: { USD: ON, EUR: ON, GBP: ON, MXN: ON },
        held: [usdAccount, eurAccount],
        card: ON,
    }),
    'verification-new-user': screen('Mock "New user": the ID check card with Start; nothing set up yet.', {
        residence: 'DE',
        identity: 'not_started',
    }),
    'verification-declared-qr': screen('Mock "Declared crypto and QR": QR payments Available, no account set up.', {
        residence: 'DE',
    }),
    'verification-declared-local': screen(
        'Mock "Declared an ARS deposit": the ARS transfer makes Accounts Available.',
        {
            residence: 'AR',
            local: ON,
        }
    ),
    'verification-later-account': screen(
        'Mock "A later account": USD held, EUR under review; Accounts reads Available.',
        {
            residence: 'AR',
            local: ON,
            bank: { USD: ON, EUR: IN_REVIEW },
            held: [usdAccount],
        }
    ),
    'verification-nothing-set-up': screen('Mock "Approved, QR only": QR payments Available, Accounts Not set up.', {
        residence: 'AR',
        local: READY,
    }),
    'verification-waiting': screen('Mock "Waiting on a provider": USD and EUR under review.', {
        residence: 'DE',
        bank: { USD: IN_REVIEW, EUR: IN_REVIEW },
    }),
    'verification-not-approved': screen('Mock "A provider said no": USD and EUR not approved.', {
        residence: 'DE',
        bank: { USD: REFUSED, EUR: REFUSED },
    }),
    'verification-document-task': screen('Mock "Approved, selfie retake": the retake notice above Available methods.', {
        residence: 'AR',
        local: ON,
        identity: 'retake',
    }),
    'verification-euros-held': screen('Mock "Dollars work, euros held": USD works, so Accounts reads Available.', {
        residence: 'AR',
        local: ON,
        bank: { USD: ON, EUR: ADDRESS },
        held: [usdAccount],
    }),
    'verification-address-needed': screen('Mock "Proof of address needed": Accounts reads Action needed.', {
        residence: 'DE',
        bank: { USD: ADDRESS, EUR: ADDRESS },
    }),
    'verification-card-approved': screen('Mock "Card approved": the Peanut Card Available.', {
        residence: 'AR',
        local: ON,
        card: ON,
    }),
    'verification-brazil-pix': screen('Mock "Brazil: Pix": the BRL transfer makes Accounts Available.', {
        residence: 'BR',
        local: ON,
    }),
    'verification-documents-started': screen('Mock "Left part way": the ID check card with Continue.', {
        residence: 'DE',
        identity: 'part_way',
    }),
    'verification-questions-answered': questionsAnswered,
    'verification-questions-read-failed': {
        ...questionsAnswered,
        about: 'The questions read fails: the four steps with none marked, and the button the identity gives.',
        fails: ['GET /users/kyc/questions'],
    },
    'verification-documents-in-review': screen('Mock "Documents in review": the review notice; nothing set up yet.', {
        residence: 'DE',
        identity: 'processing',
    }),
    'verification-documents-in-review-late': screen(
        'Documents in review for over a week: "This is taking longer than usual." and Message us.',
        { residence: 'DE', identity: 'processing_late' }
    ),
    'verification-no-card-access': {
        ...screen('Spec 9.5: a resident the card is not offered to. The bottom bar still shows Card; /card explains.', {
            residence: 'DE',
            card: NOT_HERE,
        }),
        route: '/card',
        responses: {
            ...responses({ residence: 'DE', card: NOT_HERE }),
            'GET /card': { isEligible: false, geoProhibited: true },
        },
        capture: undefined,
    },
    'verification-documents-refused': screen(
        'Mock "Documents not accepted": the refusal notice with Contact support.',
        {
            residence: 'DE',
            identity: 'failed',
        }
    ),
    'verification-documents-refused-duplicate': screen(
        'The ID is on another Peanut account: the notice says the duplicate message every screen shows, with Contact support.',
        { residence: 'DE', identity: 'duplicate' }
    ),
    'verification-restart-pending': {
        ...screen(
            'An open unsubmitted ID restart: keeps working methods Available and shows the Finish your new ID check notice with Continue (TASK-25960).',
            { residence: 'DE', bank: { USD: ON, EUR: ON }, held: [usdAccount, eurAccount], identity: 'restart_pending' }
        ),
        capture: { expectSelector: '[data-testid="verification-id-notice"]' },
    },
    'verification-card-document-country-unsupported': {
        ...screen(
            'Card refused for document issuing country: explains residence ID is needed and warns QR payments may pause during the check (TASK-25960).',
            { residence: 'DE', card: { state: 'refused', reason: 'document_country_unsupported' } }
        ),
        route: '/card',
        responses: {
            ...responses({ residence: 'DE', card: { state: 'refused', reason: 'document_country_unsupported' } }),
            'GET /users/kyc/details': {
                ...(responses({ residence: 'DE', card: { state: 'refused', reason: 'document_country_unsupported' } })[
                    'GET /users/kyc/details'
                ] as Record<string, unknown>),
                document: { type: 'PASSPORT', country: 'TUR' },
            },
            'GET /card': { isEligible: true, geoProhibited: false },
            'GET /rain/cards': {
                status: { hasApplication: false, railStatus: null, applicationStatus: null },
                cards: [],
                balance: null,
            },
        },
        capture: { expectSelector: '[data-testid="document-request"]' },
    },
}
