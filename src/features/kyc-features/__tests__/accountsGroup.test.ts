import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { accountsGroupWord, groupWord } from '../accountsGroup'

const e = (state: FeatureReportEntry['state'], more: Partial<FeatureReportEntry> = {}): FeatureReportEntry => ({
    state,
    ...more,
})
const NOT_HERE = e('refused', { offered: false, reason: 'local_residence_unsupported' })

/** A German resident: no transfers; the bank accounts as given. */
function report(
    bank: Record<string, FeatureReportEntry>,
    local: Record<string, FeatureReportEntry> = {}
): FeatureReport {
    return {
        qr: e('on'),
        bank: {
            ...e('ready'),
            accounts: { USD: e('ready'), EUR: e('ready'), GBP: e('ready'), MXN: e('ready'), ...bank },
        },
        local: { ...e('refused'), accounts: { ARS: NOT_HERE, BRL: NOT_HERE, ...local } },
        card: e('ready'),
    }
}

describe('groupWord', () => {
    it('picks the best state: Available, Action needed, Under review, Getting ready, Not set up, Not approved', () => {
        expect(groupWord(['not_approved', 'available'])).toBe('available')
        expect(groupWord(['not_approved', 'under_review', 'action_needed'])).toBe('action_needed')
        expect(groupWord(['getting_ready', 'under_review'])).toBe('under_review')
        expect(groupWord(['not_set_up', 'getting_ready'])).toBe('getting_ready')
        expect(groupWord(['not_approved', 'not_set_up'])).toBe('not_set_up')
        expect(groupWord(['not_approved'])).toBe('not_approved')
    })

    it('shows nothing when no member is shown', () => {
        expect(groupWord([null, null])).toBeNull()
        expect(groupWord([])).toBeNull()
    })
})

describe('accountsGroupWord (spec 4.3)', () => {
    it('reads USD and EUR before any request', () => {
        expect(accountsGroupWord(report({}))).toBe('not_set_up')
    })

    it('reads the accounts the user asked for, not the ones left to open', () => {
        expect(accountsGroupWord(report({ USD: e('refused'), EUR: e('refused') }))).toBe('not_approved')
        expect(accountsGroupWord(report({ EUR: e('setting_up', { inReview: true }) }))).toBe('under_review')
        expect(accountsGroupWord(report({ USD: e('action_required', { action: 'x' }), EUR: e('refused') }))).toBe(
            'action_needed'
        )
    })

    it('reads Available while one account works, whatever another asks (spec 9.7)', () => {
        expect(accountsGroupWord(report({ EUR: e('action_required', { action: 'x' }) }), { USD: 'available' })).toBe(
            'available'
        )
    })

    it('counts the transfers of the residence', () => {
        expect(accountsGroupWord(report({}, { ARS: e('on') }))).toBe('available')
        expect(accountsGroupWord(report({ USD: e('refused') }, { ARS: e('setting_up') }))).toBe('getting_ready')
    })

    it('counts an approved currency with no standing account as Available: the approval is the news', () => {
        expect(accountsGroupWord(report({ USD: e('on') }))).toBe('available')
        expect(accountsGroupWord(report({ USD: e('on'), EUR: e('refused') }))).toBe('available')
    })

    it('keeps Not set up for an entry the ID check holds or one in state ready', () => {
        const verify = e('action_required', { action: 'verify' })
        expect(accountsGroupWord(report({ USD: verify, EUR: verify, GBP: verify, MXN: verify }))).toBe('not_set_up')
        expect(accountsGroupWord(report({}))).toBe('not_set_up')
    })

    it('lets a held account speak for its currency', () => {
        expect(accountsGroupWord(report({ USD: e('setting_up') }), { USD: 'getting_ready' })).toBe('getting_ready')
        expect(accountsGroupWord(report({}), { COP: 'getting_ready' })).toBe('getting_ready')
    })

    it('works with the fields of api#2301 absent', () => {
        const old = report({ USD: e('setting_up') })
        old.local.accounts = { ARS: e('refused', { reason: 'local_residence_unsupported' }) }
        expect(accountsGroupWord(old)).toBe('getting_ready')
    })
})

describe('the Bridge waitlist (TASK-25921)', () => {
    const WAITLIST = e('refused', { reason: 'bank_waitlist', offered: true })

    it('reads Waitlist for the accounts the user asked for', () => {
        expect(accountsGroupWord(report({ USD: WAITLIST, EUR: WAITLIST, GBP: WAITLIST, MXN: WAITLIST }))).toBe(
            'waitlist'
        )
    })

    it('ranks after Not set up and before Not approved', () => {
        expect(groupWord(['waitlist', 'available'])).toBe('available')
        expect(groupWord(['waitlist', 'not_set_up'])).toBe('not_set_up')
        expect(groupWord(['not_approved', 'waitlist'])).toBe('waitlist')
    })
})
