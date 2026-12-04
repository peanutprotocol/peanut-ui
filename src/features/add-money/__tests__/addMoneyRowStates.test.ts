import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { addMoneyRowStates } from '../addMoneyMethods'

// The Add rows in the six words (TASK-25133, spec 6.5), with and without the optional fields of api#2301
// (`inReview`, `offered`): without them every `setting_up` reads Getting ready.

const ON: FeatureReportEntry = { state: 'on' }
const READY: FeatureReportEntry = { state: 'ready' }
const VERIFY: FeatureReportEntry = { state: 'action_required', action: 'verify' }
const SETTING_UP: FeatureReportEntry = { state: 'setting_up' }
const IN_REVIEW: FeatureReportEntry = { state: 'setting_up', inReview: true }
const ADDRESS: FeatureReportEntry = { state: 'action_required', action: 'sumsub:address_of_residence' }
const REFUSED: FeatureReportEntry = { state: 'refused', reason: 'provider_rejected' }
const NOT_HERE: FeatureReportEntry = { state: 'refused', reason: 'local_residence_unsupported' }

function report(
    bank: Record<string, FeatureReportEntry>,
    local: Record<string, FeatureReportEntry> = {}
): FeatureReport {
    const all = { USD: READY, EUR: READY, GBP: READY, MXN: READY, ...bank }
    return {
        qr: ON,
        card: READY,
        bank: { ...READY, accounts: all },
        local: { ...READY, accounts: { ARS: NOT_HERE, BRL: NOT_HERE, ...local } },
    }
}
const rows = (r: FeatureReport | undefined, identityVerified = true, held = {}) =>
    addMoneyRowStates({ report: r, held, identityVerified })

describe('the bank row', () => {
    it('reads not-asked when the user asked for none', () => {
        expect(rows(report({})).bank).toEqual({ kind: 'not-asked' })
    })

    it('waits Getting ready while the provider sets the accounts up', () => {
        expect(rows(report({ USD: SETTING_UP, EUR: SETTING_UP })).bank).toEqual({
            kind: 'status',
            word: 'getting_ready',
        })
    })

    it('reads Under review only when the API says the provider reviews (inReview)', () => {
        expect(rows(report({ USD: IN_REVIEW, EUR: IN_REVIEW })).bank).toEqual({ kind: 'status', word: 'under_review' })
    })

    it('reads Action needed when the provider asks for a document, naming the step and currency', () => {
        expect(rows(report({ USD: ADDRESS, EUR: ADDRESS })).bank).toEqual({
            kind: 'status',
            word: 'action_needed',
            actionSummary: 'addHomeAddress',
            actionCurrency: 'USD',
            actionKey: 'sumsub:address_of_residence',
        })
    })

    it('derives acceptTerms and the asking currency for SEPA terms_of_service_v2', () => {
        const sepaTos: FeatureReportEntry = {
            state: 'action_required',
            reason: 'bridge_tos_v2_required',
            action: 'accept-tos:sepa',
        }
        const result = addMoneyRowStates({
            report: report({ USD: IN_REVIEW, EUR: sepaTos }),
            held: {},
            identityVerified: true,
            nextActions: [{ key: 'accept-tos:sepa', kind: 'accept-tos', purpose: 'accept-bridge-tos-sepa' }],
        })
        expect(result.bank).toEqual({
            kind: 'status',
            word: 'action_needed',
            actionSummary: 'acceptTerms',
            actionCurrency: 'EUR',
            actionKey: 'accept-tos:sepa',
        })
    })

    it('reads Not approved when the provider refused the accounts asked for', () => {
        expect(rows(report({ USD: REFUSED, EUR: REFUSED })).bank).toMatchObject({ word: 'not_approved' })
    })

    it('reads the word of an account asked for without USD', () => {
        expect(rows(report({ EUR: IN_REVIEW })).bank).toEqual({ kind: 'status', word: 'under_review' })
    })

    it('is the bank transfer once one works, whatever the others ask', () => {
        expect(rows(report({ USD: ON, EUR: ADDRESS })).bank).toEqual({ kind: 'works' })
        expect(rows(report({ USD: ON, EUR: ON })).bank).toEqual({ kind: 'works' })
    })

    it('reads a held account by its own status, before its currency entry', () => {
        expect(rows(report({ USD: SETTING_UP }), true, { USD: 'available' }).bank).toEqual({ kind: 'works' })
    })

    it('opens only after the ID check while nothing is asked and the ID check is not done', () => {
        expect(rows(report({ USD: VERIFY, EUR: VERIFY }), false).bank).toEqual({ kind: 'before-id-check' })
    })

    it('is today’s bank transfer while no report is in, or no bank account is offered', () => {
        expect(rows(undefined).bank).toEqual({ kind: 'unknown' })
        const closed = { state: 'refused', reason: 'bank_residence_unsupported', offered: false } as const
        expect(rows(report({ USD: closed, EUR: closed, GBP: closed, MXN: closed, COP: closed })).bank).toEqual({
            kind: 'unknown',
        })
    })
})

describe('a local transfer row', () => {
    it.each([
        ['on', ON, 'available'],
        ['ready', READY, 'not_set_up'],
        ['setting_up', SETTING_UP, 'getting_ready'],
        ['setting_up with inReview', IN_REVIEW, 'under_review'],
        ['action_required', ADDRESS, 'action_needed'],
        ['refused', REFUSED, 'not_approved'],
    ] as const)('reads %s as %s', (_, entry, word) => {
        expect(rows(report({}, { ARS: entry, BRL: entry }))).toMatchObject({
            ars: { word, beforeIdCheck: false },
            pix: { word, beforeIdCheck: false },
        })
    })

    it('is not shown where the residence closes it, with or without offered', () => {
        expect(rows(report({}, { ARS: NOT_HERE })).ars.word).toBeNull()
        expect(rows(report({}, { ARS: { ...REFUSED, offered: false } })).ars.word).toBeNull()
    })

    it('opens only after the ID check before it', () => {
        expect(rows(report({}, { ARS: VERIFY }), false).ars).toEqual({ word: 'not_set_up', beforeIdCheck: true })
        // a transfer that already works stays usable during a selfie retake
        expect(rows(report({}, { ARS: ON }), false).ars).toEqual({ word: 'available', beforeIdCheck: false })
    })
})
