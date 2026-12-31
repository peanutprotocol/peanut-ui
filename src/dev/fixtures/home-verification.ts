// Home during and after onboarding (TASK-25133, spec 6.1 and 6.2), one fixture per case of the mock
// (projects/kyc-status-transparency/verification-mock-2026-11-27.html in mono), named after the case.
// `home-checklist-*` is Home before the first payment; `home-activity-*` is Home after it, for the
// cases where it differs from a plain Home (an Activity row, or the one card). The states come from
// the verification drawers' fixtures, so one case reads the same on every screen.
//
// Every person here is invented; no identifier is real (peanut-ui is a public repo).

import type { FeatureReportEntry, NextAction, SignupIntents } from '@/types/capabilities'
import type { Fixture } from './types'
import { DUPLICATE_IDENTITY, eurAccount, responses, usdAccount, type State } from './verification'

const ON: FeatureReportEntry = { state: 'on' }
const READY: FeatureReportEntry = { state: 'ready' }
/**
 * The API sends a wait with the time it began, which places its Activity row: two hours ago sits between
 * the demo payments of today and yesterday. A refusal carries the time it came (api#2352): 30 hours ago
 * sits between the payments of yesterday and three days ago. Some refusals still come without a time;
 * REFUSED_NO_TIME keeps that case, whose rows sort last.
 */
const IN_REVIEW: FeatureReportEntry = {
    state: 'setting_up',
    inReview: true,
    since: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
}
const REFUSED: FeatureReportEntry = {
    state: 'refused',
    reason: 'provider_rejected',
    since: new Date(Date.now() - 30 * 60 * 60_000).toISOString(),
}
const REFUSED_NO_TIME: FeatureReportEntry = { state: 'refused', reason: 'provider_rejected' }
const ADDRESS: FeatureReportEntry = { state: 'action_required', action: 'sumsub:address_of_residence' }

/** A document the provider asks for that is not the proof of address: Home's card has no name for the step. */
const OTHER_DOCUMENT_STEP: NextAction = {
    key: 'sumsub:source_of_funds',
    kind: 'sumsub',
    purpose: 'unlock-bridge',
    levelKey: 'source_of_funds',
}
const OTHER_DOCUMENT: FeatureReportEntry = { state: 'action_required', action: OTHER_DOCUMENT_STEP.key }

/** The step the proof-of-address entries name; Home's card reads it from `nextActions`. */
const ADDRESS_STEP: NextAction = {
    key: 'sumsub:address_of_residence',
    kind: 'sumsub',
    purpose: 'unlock-bridge',
    levelKey: 'address_of_residence',
}

/** What the user declared at signup, as the mock's four answers. */
const INTENT: Record<'qr' | 'local' | 'bank' | 'bankcard', SignupIntents> = {
    qr: { qr: true, local: false, bank: false, card: false },
    local: { qr: true, local: true, bank: false, card: false },
    bank: { qr: true, local: false, bank: true, card: false },
    bankcard: { qr: true, local: false, bank: true, card: true },
}

/** The ID check part way, in review, asking for a new selfie, or refused. */
const IDENTITY = {
    started: { status: 'action_required', notSubmitted: true },
    review: { status: 'processing' },
    retake: { status: 'action_required', rejectLabels: ['BAD_SELFIE'] },
    refused: { status: 'failed', canRetry: false },
    duplicate: DUPLICATE_IDENTITY,
} as const

interface Case {
    about: string
    state: State
    intent: keyof typeof INTENT
    identity?: (typeof IDENTITY)[keyof typeof IDENTITY]
    /** after onboarding Home differs from a plain Home: the `home-activity-*` fixture and what it shows */
    after?: string
    /** the step the account's entry names, when it is not the proof of address */
    step?: NextAction
    /** the case differs from another only after onboarding: no `home-checklist-*` fixture of its own */
    activityOnly?: true
}

const CASES: Record<string, Case> = {
    'all-working': {
        about: 'Everything works: ID verified, Add money and First payment on their default lines.',
        state: { residence: 'AR', local: ON, bank: { USD: ON, EUR: ON }, held: [usdAccount, eurAccount], card: ON },
        intent: 'bankcard',
        after: 'no status row and no card: Activity is the payments alone.',
    },
    'new-user': {
        about: 'New user: One-time ID check; the accounts open after it, so Add money is its default line.',
        state: { residence: 'DE', identity: 'not_started' },
        intent: 'bank',
    },
    'declared-qr': {
        about: 'Declared crypto and QR: ID verified; no account is declared, so Add money is its default line.',
        state: { residence: 'DE' },
        intent: 'qr',
    },
    'declared-local': {
        about: 'Declared an ARS deposit: ARS works, so Add money is its default line.',
        state: { residence: 'AR', local: ON },
        intent: 'local',
    },
    'later-account': {
        about: 'A later account: ARS and USD work; the EUR request does not change the checklist.',
        state: { residence: 'AR', local: ON, bank: { USD: ON, EUR: IN_REVIEW }, held: [usdAccount] },
        intent: 'local',
        after: 'one Activity row under the newest payment: EUR account, Account request, Under review.',
    },
    'nothing-set-up': {
        about: 'Approved, QR only: nothing declared but QR, so Add money is its default line.',
        state: { residence: 'AR', local: READY },
        intent: 'qr',
    },
    waiting: {
        about: 'Waiting on a provider: Add money reads "USD account · Under review".',
        state: { residence: 'DE', bank: { USD: IN_REVIEW, EUR: IN_REVIEW } },
        intent: 'bank',
        after: 'two Activity rows under the newest payment: the USD and EUR accounts, Under review.',
    },
    'not-approved': {
        about: 'A provider said no: Add money reads "USD account · Not approved"; no card replaces the list.',
        state: { residence: 'DE', bank: { USD: REFUSED, EUR: REFUSED } },
        intent: 'bank',
        after: 'the USD and EUR accounts, Not approved, at the time of the refusal: between the payments of yesterday and three days ago.',
    },
    'not-approved-no-time': {
        about: 'A provider said no, and the refusal came without a time.',
        state: { residence: 'DE', bank: { USD: REFUSED_NO_TIME, EUR: REFUSED_NO_TIME } },
        intent: 'bank',
        after: "the USD and EUR accounts, Not approved, with no time: their rows sort below every payment, so Home's five rows leave them out and History lists them last.",
        activityOnly: true,
    },
    'document-task': {
        about: 'Approved, selfie retake: the Verify row reads "The selfie needs a retake" in yellow; ARS still works.',
        state: { residence: 'AR', identity: 'not_started', local: ON },
        intent: 'local',
        identity: IDENTITY.retake,
        after: 'the selfie card: "The selfie needs a retake", Retake selfie.',
    },
    'euros-held': {
        about: 'Dollars work, euros held: Add money is its default line; the EUR request stays in the Accounts drawer.',
        state: { residence: 'AR', local: ON, bank: { USD: ON, EUR: ADDRESS }, held: [usdAccount] },
        intent: 'bank',
    },
    'eur-account-ready': {
        about: 'First bank account opened at $0 balance: Add money names the ready EUR account and opens its details.',
        state: { residence: 'DE', bank: { USD: ON, EUR: ON }, held: [eurAccount] },
        intent: 'bank',
    },
    'bank-approved': {
        about: 'Bank accounts just approved at $0 balance before opening a currency account.',
        state: { residence: 'DE', bank: { USD: ON, EUR: ON } },
        intent: 'bank',
    },
    'address-needed': {
        about: 'Proof of address needed: Add money reads "USD account · Action needed" in yellow and opens the step.',
        state: { residence: 'DE', bank: { USD: ADDRESS, EUR: ADDRESS } },
        intent: 'bank',
        after: 'the one card: One more document needed, for the USD account, with its step and See details.',
    },
    'card-approved': {
        about: 'Card approved: ARS works, so Add money and First payment are on their default lines.',
        state: { residence: 'AR', local: ON, card: ON },
        intent: 'local',
    },
    'brazil-pix': {
        about: 'Brazil: Pix works, so Add money is its default line.',
        state: { residence: 'BR', local: ON },
        intent: 'local',
    },
    'documents-started': {
        about: 'Left part way: the Verify row reads "Continue the ID check".',
        state: { residence: 'DE', identity: 'not_started' },
        intent: 'bank',
        identity: IDENTITY.started,
    },
    'documents-in-review': {
        about: 'Documents in review: the Verify row reads "Documents in review".',
        state: { residence: 'DE', identity: 'not_started' },
        intent: 'bank',
        identity: IDENTITY.review,
    },
    'card-waiting': {
        about: 'The card issuer reviews the card request: First payment reads "Peanut Card · Under review".',
        state: { residence: 'DE', card: IN_REVIEW },
        intent: 'bankcard',
        after: 'an Activity row for the card under the newest payment: "Card request", Under review.',
    },
    'step-needed': {
        about: 'An account asks for a document that is not the proof of address: Add money reads "USD account · Action needed".',
        state: { residence: 'DE', bank: { USD: OTHER_DOCUMENT, EUR: OTHER_DOCUMENT } },
        intent: 'bank',
        step: OTHER_DOCUMENT_STEP,
        after: 'the one card, for a document with no name of its own: "We need one more step to open this account."',
    },
    'card-closed': {
        about: 'The card is closed for the approved document.',
        activityOnly: true,
        state: {
            residence: 'DE',
            card: {
                state: 'refused',
                reason: 'document_country_closed',
                offered: true,
                since: '2026-12-20T10:00:00.000Z',
            },
        },
        intent: 'bankcard',
        after: 'the card row in Activity: Not available, and a tap says why.',
    },
    'documents-refused': {
        about: 'Documents not accepted: the one card that replaces the list, with Contact support.',
        state: { residence: 'DE', identity: 'failed' },
        intent: 'bank',
        identity: IDENTITY.refused,
        after: 'the refusal card: "The documents were not accepted", Contact support.',
    },
    'documents-refused-duplicate': {
        about: 'The ID is on another Peanut account: the one card says the duplicate message every screen shows.',
        state: { residence: 'DE', identity: 'failed' },
        intent: 'bank',
        identity: IDENTITY.duplicate,
        after: 'the refusal card with the duplicate message, Contact support.',
    },
}

function homeResponses(c: Case, activated: boolean): Record<string, unknown> {
    const all = responses(c.state)
    const me = all['GET /users/me'] as { capabilities: Record<string, unknown> }
    const verified = !c.identity && c.state.identity !== 'not_started' && c.state.identity !== 'failed'
    return {
        ...all,
        'GET /users/me': {
            ...me,
            ...(c.identity && { identityVerification: c.identity }),
            // no demo rails: an enabled one reads as "already moves money", which ticks the Verify row
            capabilities: { ...me.capabilities, rails: [], nextActions: [c.step ?? ADDRESS_STEP] },
            signupIntents: INTENT[c.intent],
            user: activated
                ? {
                      activationMilestone: 'activated',
                      isActivated: true,
                      activatedAt: '2026-11-01T00:00:00Z',
                      firstPaymentAt: '2026-11-01T00:00:00Z',
                      activationCelebratedAt: '2026-11-01T00:00:00Z',
                  }
                : {
                      activationMilestone: verified ? 'verified' : 'registered',
                      isActivated: false,
                      firstPaymentAt: null,
                      activationCelebratedAt: '2026-11-01T00:00:00Z',
                  },
        },
    }
}

export const HOME_VERIFICATION_FIXTURES: Record<string, Fixture> = Object.fromEntries(
    Object.entries(CASES).flatMap(([name, c]): [string, Fixture][] => [
        ...((c.activityOnly
            ? []
            : [
                  [
                      `home-checklist-${name}`,
                      {
                          route: '/home',
                          balance: '0',
                          about: `Home during onboarding, mock "${name}": ${c.about}`,
                          responses: homeResponses(c, false),
                          capture: {
                              expectSelector: name.startsWith('documents-refused')
                                  ? '[data-testid="home-attention"]'
                                  : '[data-testid="checklist-verify-identity"], [data-testid="checklist-add-money"]',
                          },
                      },
                  ],
              ]) as [string, Fixture][]),
        ...(c.after
            ? ([
                  [
                      `home-activity-${name}`,
                      {
                          route: '/home',
                          balance: '120',
                          about: `Home after onboarding, mock "${name}": ${c.after}`,
                          responses: homeResponses(c, true),
                      },
                  ],
              ] as [string, Fixture][])
            : []),
    ])
)
