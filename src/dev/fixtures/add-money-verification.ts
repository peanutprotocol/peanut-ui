// Add money and the page after the ID check (TASK-25133, spec 6.5), one fixture per case of the mock
// (projects/kyc-status-transparency/verification-mock-2026-11-27.html in mono), named after the case. The
// states come from the verification drawers' fixtures, so one case reads the same on every screen.
//
// Every person here is invented; no identifier is real (peanut-ui is a public repo).

import type { FeatureReportEntry } from '@/types/capabilities'
import { PAPERWORK_VERIFICATION_FIXTURES } from './paperwork-verification'
import type { Fixture } from './types'
import { eurAccount, responses, usdAccount, type State } from './verification'

const ON: FeatureReportEntry = { state: 'on' }
const READY: FeatureReportEntry = { state: 'ready' }
const SETTING_UP: FeatureReportEntry = { state: 'setting_up' }
const IN_REVIEW: FeatureReportEntry = { state: 'setting_up', inReview: true }
const REFUSED: FeatureReportEntry = { state: 'refused', reason: 'provider_rejected' }
const ADDRESS: FeatureReportEntry = { state: 'action_required', action: 'sumsub:address_of_residence' }

/** The ID check part way, in review, or asking for a new selfie; the foundation's states name the rest. */
const IDENTITY = {
    started: { status: 'action_required', notSubmitted: true },
    review: { status: 'processing' },
    retake: { status: 'action_required', rejectLabels: ['BAD_SELFIE'] },
} as const

/** The mock's cases past the ID check, and the state each one holds. */
const VERIFIED_CASES: Record<string, { about: string; state: State }> = {
    'all-working': {
        about: 'Everything works: ARS, and the bank transfer in USD and EUR.',
        state: {
            residence: 'AR',
            local: ON,
            // the mock's case approves USD and EUR only; an approval of GBP and MXN too lists them on the row
            bank: { USD: ON, EUR: ON },
            held: [usdAccount, eurAccount],
            card: ON,
        },
    },
    'declared-qr': {
        about: 'Declared crypto and QR: no bank account asked, so the row offers a US dollar account.',
        state: { residence: 'DE' },
    },
    'declared-local': {
        about: 'Declared an ARS deposit: ARS works; the row offers a US dollar account.',
        state: { residence: 'AR', local: ON },
    },
    'later-account': {
        about: 'A later account: USD works and EUR is under review, so the row reads Bank transfer, USD.',
        state: { residence: 'AR', local: ON, bank: { USD: ON, EUR: IN_REVIEW }, held: [usdAccount] },
    },
    'nothing-set-up': {
        about: 'Approved, QR only: ARS reads Not set up; the row offers a US dollar account.',
        state: { residence: 'AR', local: READY },
    },
    waiting: {
        about: 'Waiting on a provider: the US dollar account Under review, which opens the Accounts drawer.',
        state: { residence: 'DE', bank: { USD: IN_REVIEW, EUR: IN_REVIEW } },
    },
    'not-approved': {
        about: 'A provider said no: the US dollar account Not approved, which opens the Accounts drawer.',
        state: { residence: 'DE', bank: { USD: REFUSED, EUR: REFUSED } },
    },
    'euros-held': {
        about: 'Dollars work, euros held: the row reads Bank transfer, USD; the request stays in the Accounts drawer.',
        state: { residence: 'AR', local: ON, bank: { USD: ON, EUR: ADDRESS }, held: [usdAccount] },
    },
    'address-needed': {
        about: 'Proof of address needed: the US dollar account Action needed, which opens the Accounts drawer.',
        state: { residence: 'DE', bank: { USD: ADDRESS, EUR: ADDRESS } },
    },
    'card-approved': {
        about: 'Card approved: ARS works; the row offers a US dollar account.',
        state: { residence: 'AR', local: ON, card: ON },
    },
    'brazil-pix': {
        about: 'Brazil: Pix works; the row offers a US dollar account.',
        state: { residence: 'BR', local: ON },
    },
}

/** The mock's cases before the ID check: the bank row opens after it. */
const UNVERIFIED_CASES: Record<string, { about: string; state: State; identity?: object }> = {
    'new-user': {
        about: 'New user: the bank row opens after the ID check.',
        state: { residence: 'DE', identity: 'not_started' },
    },
    'document-task': {
        about: 'Approved, selfie retake: ARS still works; the bank row opens after the ID check.',
        state: { residence: 'AR', identity: 'not_started', local: ON },
        identity: IDENTITY.retake,
    },
    'documents-started': {
        about: 'Left part way: the bank row opens after the ID check.',
        state: { residence: 'DE', identity: 'not_started' },
        identity: IDENTITY.started,
    },
    'documents-in-review': {
        about: 'Documents in review: the bank row opens after the ID check.',
        state: { residence: 'DE', identity: 'not_started' },
        identity: IDENTITY.review,
    },
    'documents-refused': {
        about: 'Documents not accepted: the bank row’s drawer says nothing can be set up, with Contact support.',
        state: { residence: 'DE', identity: 'failed' },
    },
}

function addMoney(name: string, about: string, state: State, identity?: object): Fixture {
    const all = responses(state)
    return {
        route: '/add-money',
        about: `Add money, mock "${name}": ${about}`,
        responses: identity
            ? { ...all, 'GET /users/me': { ...(all['GET /users/me'] as object), identityVerification: identity } }
            : all,
        capture: { expectSelector: '[data-testid="add-money-method-bank"]' },
    }
}

/** The page a user lands on at approval, with the rows of the same state. */
function afterIdCheck(name: string, about: string, state: State): Fixture {
    return {
        route: '/verify',
        landsOn: '/verified',
        about: `The page after the ID check, mock "${name}": ${about}`,
        responses: {
            ...PAPERWORK_VERIFICATION_FIXTURES['paperwork-verification-verified'].responses,
            ...responses(state),
        },
        capture: { expectSelector: '[data-testid="verified-page"] [data-testid="verified-method-bank"]' },
    }
}

export const ADD_MONEY_VERIFICATION_FIXTURES: Record<string, Fixture> = {
    ...Object.fromEntries(
        Object.entries(VERIFIED_CASES).flatMap(([name, { about, state }]) => [
            [`add-money-${name}`, addMoney(name, about, state)],
            [`after-id-check-${name}`, afterIdCheck(name, about, state)],
        ])
    ),
    ...Object.fromEntries(
        Object.entries(UNVERIFIED_CASES).map(([name, { about, state, identity }]) => [
            `add-money-${name}`,
            addMoney(name, about, state, identity),
        ])
    ),
    // At approval the provider starts on the accounts the user declared: the mock's "after" screen of each case
    // that was still before the ID check (new user, part way, in review, not accepted).
    'after-id-check-getting-ready': afterIdCheck(
        'new-user',
        'approved, the US dollar account is Getting ready, with no tap.',
        { residence: 'DE', bank: { USD: SETTING_UP, EUR: SETTING_UP } }
    ),
}
