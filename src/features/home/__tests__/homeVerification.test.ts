/**
 * What Home says about verification (TASK-25133, spec 3, 6.1 and 6.2): one case per row of the
 * tables, with and without the optional fields of api#2301 (`notSubmitted`, `inReview`, `signupIntents`).
 */
import type { FeatureReport, FeatureReportEntry, IdentityVerification, NextAction } from '@/types/capabilities'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { accountWord } from '@/features/kyc-features/report'
import { isAccountDrawerWord } from '@/features/verification/components/AccountDrawer'
import {
    accountStepCard,
    activityStatusRows,
    addMoneyRow,
    anyAccountWorks,
    declaredAccounts,
    firstPaymentCardWord,
    homeDueTasks,
    idCheckRow,
    identityCard,
    postalStepCard,
} from '../homeVerification'

const ON: FeatureReportEntry = { state: 'on' }
const READY: FeatureReportEntry = { state: 'ready' }
const SETTING_UP: FeatureReportEntry = { state: 'setting_up' }
const IN_REVIEW: FeatureReportEntry = { state: 'setting_up', inReview: true }
const REFUSED: FeatureReportEntry = { state: 'refused', reason: 'provider_rejected' }
const ADDRESS: FeatureReportEntry = { state: 'action_required', action: 'sumsub:address_of_residence' }
const NOT_HERE: FeatureReportEntry = { state: 'refused', reason: 'local_residence_unsupported', offered: false }
/** Bridge could not use the postal code: the user corrects it in the app. */
const POSTAL: FeatureReportEntry = { state: 'refused', reason: 'invalid_bank_postal_code', action: 'contact-support' }

/** A report for one residence: the local transfers, the bank currencies and the card. */
function report(input: {
    local?: Partial<Record<'ARS' | 'BRL', FeatureReportEntry>>
    bank?: Partial<Record<'USD' | 'EUR' | 'GBP' | 'MXN', FeatureReportEntry>>
    card?: FeatureReportEntry
}): FeatureReport {
    const features = withFeatureReport({ rails: [], nextActions: [] }).features!
    return {
        ...features,
        local: { ...READY, accounts: { ARS: NOT_HERE, BRL: NOT_HERE, ...input.local } },
        bank: { ...READY, accounts: { USD: READY, EUR: READY, GBP: READY, MXN: READY, ...input.bank } },
        card: input.card ?? READY,
    }
}

const BANK = { bank: true, card: false, local: false, qr: true }
const LOCAL = { bank: false, card: false, local: true, qr: true }
const BANK_CARD = { bank: true, card: true, local: false, qr: true }
const QR = { bank: false, card: false, local: false, qr: true }

describe('the Verify identity row (spec 3)', () => {
    const row = (
        verify: Parameters<typeof idCheckRow>[0]['verify'],
        identity?: IdentityVerification,
        terminal = false
    ) => idCheckRow({ verify, identity, isTerminalFailure: terminal })

    test('not started: the one-time ID check', () => {
        expect(row('todo', { status: 'not_started' })).toBe('start')
    })
    test('left part way: continue the ID check (api#2301)', () => {
        expect(row('action_required', { status: 'action_required', notSubmitted: true })).toBe('continue')
    })
    test('an API without notSubmitted reads as Action needed', () => {
        expect(row('action_required', { status: 'action_required' })).toBe('action_needed')
    })
    test('processing: documents in review', () => {
        expect(row('in_review', { status: 'processing' })).toBe('in_review')
    })
    test('a selfie reject label: the selfie needs a retake', () => {
        expect(row('action_required', { status: 'action_required', rejectLabels: ['BAD_SELFIE'] })).toBe(
            'selfie_retake'
        )
    })
    test('the retake shows while another account already moves money (the rule reads done)', () => {
        expect(row('done', { status: 'action_required', rejectLabels: ['SELFIE_MISMATCH'] })).toBe('selfie_retake')
    })
    test('a final decision on a selfie label is no retake', () => {
        expect(row('failed', { status: 'action_required', rejectLabels: ['BAD_SELFIE'] }, true)).toBe('failed')
    })
    test('another reject label: Action needed', () => {
        expect(row('action_required', { status: 'action_required', rejectLabels: ['DOCUMENT_EXPIRED'] })).toBe(
            'action_needed'
        )
    })
    test('verified: ID verified', () => {
        expect(row('done', { status: 'verified' })).toBe('done')
    })
})

describe('the declared accounts (spec 6.1 rule 1)', () => {
    test('a resident of Argentina who declared a bank transfer: USD and EUR, never ARS', () => {
        const declared = declaredAccounts(report({ local: { ARS: ON } }), BANK)
        expect(declared.map((account) => account.currency)).toEqual(['USD', 'EUR'])
    })
    test('a declared local deposit: the transfer of the residence only', () => {
        const declared = declaredAccounts(report({ local: { ARS: ON } }), LOCAL)
        expect(declared.map((account) => account.currency)).toEqual(['ARS'])
    })
    test('a bank currency past Not set up joins USD and EUR', () => {
        const declared = declaredAccounts(report({ bank: { GBP: IN_REVIEW } }), BANK)
        expect(declared.map((account) => account.currency)).toEqual(['USD', 'EUR', 'GBP'])
    })
    test('no answers at signup: nothing is declared', () => {
        expect(declaredAccounts(report({}), null)).toEqual([])
    })
})

describe('the Add money row during onboarding (spec 6.1)', () => {
    const row = (r: FeatureReport, intents = BANK, identityVerified = true) =>
        addMoneyRow({ report: r, intents, identityVerified })

    test.each([
        ['action_needed', ADDRESS],
        ['under_review', IN_REVIEW],
        ['getting_ready', SETTING_UP],
        ['not_approved', REFUSED],
    ] as const)('the USD account reads %s', (word, entry) => {
        expect(row(report({ bank: { USD: entry, EUR: entry } }))).toEqual({
            kind: 'account',
            account: { currency: 'USD', transfer: false },
            word,
        })
    })
    test('nothing asked yet: the USD account reads Not set up', () => {
        expect(row(report({}))).toEqual({
            kind: 'account',
            account: { currency: 'USD', transfer: false },
            word: 'not_set_up',
        })
    })
    test('an API without inReview reads every wait as Getting ready', () => {
        expect(row(report({ bank: { USD: SETTING_UP, EUR: SETTING_UP } }))).toMatchObject({ word: 'getting_ready' })
    })
    test('a request outranks a wait: Action needed comes first', () => {
        expect(row(report({ bank: { USD: IN_REVIEW, EUR: ADDRESS } }))).toEqual({
            kind: 'account',
            account: { currency: 'EUR', transfer: false },
            word: 'action_needed',
        })
    })
    test('rule 2: one declared account works, so the row is the default line, even with a request on another', () => {
        expect(row(report({ bank: { USD: ON, EUR: ADDRESS } }))).toEqual({ kind: 'default' })
    })
    test('rule 1: an account the user did not declare never shows', () => {
        // declared a local deposit; the bank accounts wait, ARS works
        expect(row(report({ local: { ARS: ON }, bank: { USD: IN_REVIEW } }), LOCAL)).toEqual({ kind: 'default' })
        // declared crypto and QR only
        expect(row(report({ bank: { USD: ADDRESS } }), QR)).toEqual({ kind: 'default' })
    })
    test('a declared local transfer that waits names the currency', () => {
        expect(row(report({ local: { ARS: SETTING_UP } }), LOCAL)).toEqual({
            kind: 'account',
            account: { currency: 'ARS', transfer: true },
            word: 'getting_ready',
        })
    })
    test('the Bridge postal code reads Action needed', () => {
        expect(row(report({ bank: { USD: POSTAL, EUR: POSTAL } }))).toEqual({
            kind: 'account',
            account: { currency: 'USD', transfer: false },
            word: 'action_needed',
        })
    })
    test('before the ID check the row is the default line', () => {
        expect(row(report({ bank: { USD: ADDRESS } }), BANK, false)).toEqual({ kind: 'default' })
    })
    test('an API without signupIntents and no answers: the default line', () => {
        expect(
            addMoneyRow({ report: report({ bank: { USD: ADDRESS } }), intents: null, identityVerified: true })
        ).toEqual({ kind: 'default' })
    })
    test('an already-opened bank account at $0 names that account and links straight to its details', () => {
        expect(
            addMoneyRow({
                report: report({ bank: { USD: ON, EUR: ON } }),
                intents: BANK,
                identityVerified: true,
                openBankAccounts: [{ currency: 'EUR', corridor: 'SEPA_EU' }],
            })
        ).toEqual({ kind: 'open_account', account: { currency: 'EUR', corridor: 'SEPA_EU' } })

        expect(
            addMoneyRow({
                report: report({ bank: { USD: ON, EUR: ON } }),
                intents: BANK,
                identityVerified: true,
                openBankAccounts: [
                    { currency: 'USD', corridor: 'ACH_US' },
                    { currency: 'EUR', corridor: 'SEPA_EU' },
                ],
            })
        ).toEqual({ kind: 'open_accounts' })
    })
})

describe('the First payment row (spec 6.1)', () => {
    const word = (card: FeatureReportEntry, intents = BANK_CARD, identityVerified = true) =>
        firstPaymentCardWord({ report: report({ card }), intents, identityVerified })

    test('a declared card under review', () => {
        expect(word(IN_REVIEW)).toBe('under_review')
    })
    test('a card report not read yet keeps the default line', () => {
        expect(word({ state: 'pending' })).toBeNull()
    })
    test('a declared card not approved', () => {
        expect(word(REFUSED)).toBe('not_approved')
    })
    test('a declared card closed for the document', () => {
        expect(word({ ...REFUSED, reason: 'document_country_closed', offered: true })).toBe('not_available')
    })
    test('a card not offered where the user lives keeps the default line', () => {
        expect(word({ ...REFUSED, offered: false })).toBeNull()
    })
    test('an available or not set up card keeps the default line', () => {
        expect(word(ON)).toBeNull()
        expect(word(READY)).toBeNull()
    })
    test('a card the user did not declare keeps the default line', () => {
        expect(word(REFUSED, BANK)).toBeNull()
    })
    test('before the ID check the default line', () => {
        expect(word(REFUSED, BANK_CARD, false)).toBeNull()
    })
})

describe('the Activity rows after onboarding (spec 6.2 rule 1)', () => {
    test('each wait or refusal is one row, the card last', () => {
        const rows = activityStatusRows({
            report: report({ local: { ARS: ON }, bank: { USD: ON, EUR: IN_REVIEW }, card: REFUSED }),
            identityVerified: true,
        })
        expect(rows).toEqual([
            { kind: 'account', account: { currency: 'EUR', transfer: false }, word: 'under_review' },
            { kind: 'card', word: 'not_approved' },
        ])
    })
    test("a row carries its entry's time, which places it in Activity; a refusal has none", () => {
        const since = '2026-11-29T10:00:00.000Z'
        const rows = activityStatusRows({
            report: report({
                local: { BRL: REFUSED },
                bank: { USD: { ...IN_REVIEW, since } },
                card: { ...SETTING_UP, since },
            }),
            identityVerified: true,
        })
        expect(rows).toEqual([
            { kind: 'account', account: { currency: 'BRL', transfer: true }, word: 'not_approved' },
            { kind: 'account', account: { currency: 'USD', transfer: false }, word: 'under_review', since },
            { kind: 'card', word: 'getting_ready', since },
        ])
        expect(rows[0]).not.toHaveProperty('since')
    })
    test('an Available, Not set up or Action needed account has no row', () => {
        const rows = activityStatusRows({
            report: report({ local: { ARS: ON }, bank: { USD: ON, EUR: ADDRESS } }),
            identityVerified: true,
        })
        expect(rows).toEqual([])
    })
    test('a card closed for the document keeps its row, as Not available (TASK-26372)', () => {
        const since = '2026-12-20T10:00:00.000Z'
        const card = { state: 'refused' as const, reason: 'document_country_closed', offered: true, since }
        expect(activityStatusRows({ report: report({ card }), identityVerified: true })).toEqual([
            { kind: 'card', word: 'not_available', since },
        ])
    })
    test('a card not offered where the user lives has no row', () => {
        const card = { state: 'refused' as const, offered: false }
        expect(activityStatusRows({ report: report({ card }), identityVerified: true })).toEqual([])
    })
    test("an open request for more information is a row, at the request's time (TASK-25645)", () => {
        const opened = '2026-12-01T09:00:00.000Z'
        const request = {
            id: 'req-1',
            provider: 'bridge' as const,
            state: 'open' as const,
            deadline: '2027-01-04T00:00:00.000Z',
            onExpiry: 'close_request' as const,
            itemCount: 2,
            since: opened,
        }
        const waiting = { ...IN_REVIEW, since: '2026-10-01T00:00:00.000Z', informationRequest: request }
        const rows = activityStatusRows({ report: report({ bank: { USD: waiting } }), identityVerified: true })
        expect(rows).toEqual([
            { kind: 'account', account: { currency: 'USD', transfer: false }, word: 'action_needed', since: opened },
        ])
        // an API before the request's time: the wait's own time places the row
        const { since: _since, ...untimed } = request
        expect(
            activityStatusRows({
                report: report({ bank: { USD: { ...waiting, informationRequest: untimed } } }),
                identityVerified: true,
            })[0]
        ).toHaveProperty('since', '2026-10-01T00:00:00.000Z')
    })
    test('the Bridge postal code has no row: its card offers the correction', () => {
        expect(
            activityStatusRows({ report: report({ bank: { USD: POSTAL, EUR: POSTAL } }), identityVerified: true })
        ).toEqual([])
    })
    test('the other bank currencies stay in the Accounts drawer', () => {
        const rows = activityStatusRows({ report: report({ bank: { GBP: IN_REVIEW } }), identityVerified: true })
        expect(rows).toEqual([])
    })
    test('before the ID check there are no rows', () => {
        expect(activityStatusRows({ report: report({ bank: { USD: REFUSED } }), identityVerified: false })).toEqual([])
    })
    test('an account the user holds is read by its own status, as its drawer reads it (TASK-25133)', () => {
        // the report still says in review, but the account works: no row, as the drawer has none to open
        expect(
            activityStatusRows({
                report: report({ bank: { USD: IN_REVIEW } }),
                identityVerified: true,
                held: { USD: 'active' },
            })
        ).toEqual([])
        // while the held account is opened, the report says what the provider decided
        expect(
            activityStatusRows({
                report: report({ bank: { USD: REFUSED } }),
                identityVerified: true,
                held: { USD: 'provisioning' },
            })
        ).toEqual([{ kind: 'account', account: { currency: 'USD', transfer: false }, word: 'not_approved' }])
    })
    test("every row shows its drawer's word, and the drawer has a view for it (TASK-25133)", () => {
        const heldStatuses = [undefined, 'unclaimed', 'provisioning', 'active', 'retiring', 'revoked'] as const
        for (const held of heldStatuses) {
            for (const entry of [ON, READY, SETTING_UP, IN_REVIEW, REFUSED, ADDRESS, POSTAL]) {
                const rows = activityStatusRows({
                    report: report({ bank: { USD: entry } }),
                    identityVerified: true,
                    held: { USD: held },
                })
                for (const row of rows) {
                    expect(row.word).toBe(accountWord(held, entry))
                    expect(isAccountDrawerWord(row.word)).toBe(true)
                }
            }
        }
    })
})

describe('the one card after onboarding (spec 6.2 rule 2)', () => {
    test('a proof of address while no account works', () => {
        expect(
            accountStepCard({ report: report({ bank: { USD: ADDRESS, EUR: ADDRESS } }), identityVerified: true })
        ).toEqual({
            account: { currency: 'USD', transfer: false },
            addressStep: true,
        })
    })
    test('another step names no address', () => {
        const step: FeatureReportEntry = { state: 'action_required', action: 'accept-tos:sepa' }
        expect(accountStepCard({ report: report({ bank: { EUR: step } }), identityVerified: true })).toEqual({
            account: { currency: 'EUR', transfer: false },
            addressStep: false,
        })
    })
    test('the Bridge postal code is no document task: the card names the account that has one', () => {
        expect(
            accountStepCard({ report: report({ bank: { USD: POSTAL, EUR: ADDRESS } }), identityVerified: true })
        ).toEqual({ account: { currency: 'EUR', transfer: false }, addressStep: true })
        expect(accountStepCard({ report: report({ bank: { USD: POSTAL } }), identityVerified: true })).toBeNull()
    })
    test('no card while an account works', () => {
        const r = report({ local: { ARS: ON }, bank: { EUR: ADDRESS } })
        expect(anyAccountWorks(r)).toBe(true)
        expect(accountStepCard({ report: r, identityVerified: true })).toBeNull()
    })
    test('no card before the ID check', () => {
        expect(accountStepCard({ report: report({ bank: { USD: ADDRESS } }), identityVerified: false })).toBeNull()
    })
})

describe('the postal code card, in both Home stages', () => {
    test('the first bank account Bridge refused over the postal code', () => {
        expect(
            postalStepCard({ report: report({ bank: { EUR: POSTAL, GBP: POSTAL } }), identityVerified: true })
        ).toEqual({
            currency: 'EUR',
            transfer: false,
        })
    })
    test('shows while another account works: the correction is the only way to this one', () => {
        expect(
            postalStepCard({ report: report({ local: { ARS: ON }, bank: { USD: POSTAL } }), identityVerified: true })
        ).toEqual({ currency: 'USD', transfer: false })
    })
    test('no card for any other refusal, or another provider', () => {
        expect(postalStepCard({ report: report({ bank: { USD: REFUSED } }), identityVerified: true })).toBeNull()
        expect(
            postalStepCard({
                report: report({ bank: { USD: { ...POSTAL, provider: 'manteca' } } }),
                identityVerified: true,
            })
        ).toBeNull()
    })
    test('no card before the ID check', () => {
        expect(postalStepCard({ report: report({ bank: { USD: POSTAL } }), identityVerified: false })).toBeNull()
    })
})

describe('the large task cards after onboarding (spec 6.2 rule 2)', () => {
    const document: NextAction = {
        key: 'bridge-document:sumsub:address_of_residence',
        kind: 'sumsub',
        purpose: 'unlock-bridge',
    }
    const terms: NextAction = { key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'unlock-bridge' }
    const dated: NextAction = { key: 'document', kind: 'sumsub', effectiveDate: '2027-01-01', purpose: 'unlock-bridge' }
    const card: NextAction = { key: 'card-document:sumsub:proof_of_address', kind: 'sumsub', purpose: 'unlock-bridge' }
    const tasks = [document, terms, dated, card]

    test('while no account works every task shows', () => {
        expect(homeDueTasks(tasks, report({ bank: { USD: ADDRESS } }))).toEqual(tasks)
    })
    test("with an account that works, an account's own step leaves Home", () => {
        expect(homeDueTasks(tasks, report({ local: { ARS: ON } }))).toEqual([dated, card])
    })
})

describe('the identity cards after onboarding (spec 6.2 rule 2)', () => {
    test('the selfie retake keeps its card', () => {
        expect(
            identityCard({
                identity: { status: 'action_required', rejectLabels: ['BAD_SELFIE'] },
                isTerminalFailure: false,
                isRegionRestricted: false,
            })
        ).toBe('selfie_retake')
    })
    test('the final refusal keeps its card', () => {
        expect(
            identityCard({
                identity: { status: 'failed', canRetry: false },
                isTerminalFailure: true,
                isRegionRestricted: false,
            })
        ).toBe('documents_refused')
    })
    test('a verified or reviewing identity has none', () => {
        expect(
            identityCard({ identity: { status: 'verified' }, isTerminalFailure: false, isRegionRestricted: false })
        ).toBeNull()
        expect(
            identityCard({ identity: { status: 'processing' }, isTerminalFailure: false, isRegionRestricted: false })
        ).toBeNull()
    })
})
