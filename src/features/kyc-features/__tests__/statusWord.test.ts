import type { FeatureReportEntry } from '@/types/capabilities'
import { entryChip, heldAccountWord, offeredStatusWord, routeWord, statusWord } from '../report'

const entry = (state: FeatureReportEntry['state'], more: Partial<FeatureReportEntry> = {}): FeatureReportEntry => ({
    state,
    ...more,
})

describe('statusWord: the table "a method or an account" of design.md', () => {
    it.each([
        ['on', {}, 'available'],
        ['on', { offered: true }, 'available'],
        ['setting_up', {}, 'getting_ready'],
        ['setting_up', { inReview: false }, 'getting_ready'],
        ['setting_up', { inReview: true }, 'under_review'],
        ['setting_up', { inReview: true, offered: true }, 'under_review'],
        ['action_required', { action: 'sumsub:address_of_residence' }, 'action_needed'],
        ['action_required', { action: 'bridge-hosted:x' }, 'action_needed'],
        ['action_required', { action: 'verify' }, 'not_set_up'],
        ['refused', { reason: 'provider_rejected' }, 'not_approved'],
        ['refused', { reason: 'provider_rejected', offered: true }, 'not_approved'],
        // dev's API: a refusal may carry a step; the word stays Not approved
        ['refused', { reason: 'provider_rejected', action: 'identity' }, 'not_approved'],
        ['ready', {}, 'not_set_up'],
        ['ready', { action: 'activate' }, 'not_set_up'],
        ['ready', { offered: true }, 'not_set_up'],
    ] as const)('%s %j reads %s', (state, more, word) => {
        expect(statusWord(entry(state, more))).toBe(word)
    })

    it('reads "Getting ready" for every setting_up while the API sends no inReview', () => {
        expect(statusWord(entry('setting_up', { action: 'wait:bridge', reason: 'requirements_in_review' }))).toBe(
            'getting_ready'
        )
    })

    it('reads inReview only on a setting_up entry', () => {
        expect(statusWord(entry('on', { inReview: true }))).toBe('available')
        expect(statusWord(entry('ready', { inReview: true }))).toBe('not_set_up')
    })

    it('reads an entry the ID check holds as not set up, never "Action needed"', () => {
        expect(statusWord(entry('action_required', { action: 'verify', reason: 'identity_in_review' }))).toBe(
            'not_set_up'
        )
    })

    it.each(['on', 'setting_up', 'action_required', 'refused', 'ready', 'pending'] as const)(
        'reads %s not offered where the user lives as Not available',
        (state) => {
            expect(statusWord(entry(state, { offered: false }))).toBe('not_available')
            expect(statusWord(entry(state, { offered: false, inReview: true }))).toBe('not_available')
        }
    )

    it('falls back to the residence reason on an API that sends no offered', () => {
        expect(statusWord(entry('refused', { reason: 'local_residence_unsupported' }))).toBe('not_available')
        expect(statusWord(entry('refused', { reason: 'local_served_elsewhere' }))).toBe('not_available')
        expect(statusWord(entry('refused', { reason: 'manteca_account_rejected' }))).toBe('not_approved')
        // offered wins over the reason
        expect(statusWord(entry('refused', { reason: 'local_residence_unsupported', offered: true }))).toBe(
            'not_approved'
        )
    })

    it('reads the Bridge postal code refusal as Action needed: the user corrects it without support', () => {
        const postal = { reason: 'invalid_bank_postal_code', action: 'contact-support' }
        expect(statusWord(entry('refused', postal))).toBe('action_needed')
        expect(statusWord(entry('refused', { ...postal, provider: 'bridge' }))).toBe('action_needed')
        // only Bridge sends the reason; another provider's refusal stays a refusal
        expect(statusWord(entry('refused', { ...postal, provider: 'manteca' }))).toBe('not_approved')
        // any other refusal still reads Not approved
        expect(statusWord(entry('refused', { reason: 'submission_failed', action: 'contact-support' }))).toBe(
            'not_approved'
        )
        expect(statusWord(entry('refused', { reason: 'provider_rejected', provider: 'bridge' }))).toBe('not_approved')
    })

    it('has no word without an answer: no entry, pending, or a state a newer API added', () => {
        expect(statusWord(undefined)).toBeNull()
        expect(statusWord(entry('pending'))).toBeNull()
        expect(statusWord(entry('pending', { inReview: true }))).toBeNull()
        expect(statusWord(entry('later' as FeatureReportEntry['state']))).toBeNull()
    })
})

describe('offeredStatusWord: the screens that leave a row not offered out', () => {
    it('reads Not available as no row, and every other word as statusWord does', () => {
        expect(offeredStatusWord(entry('ready', { offered: false }))).toBeNull()
        expect(offeredStatusWord(entry('refused', { reason: 'local_residence_unsupported' }))).toBeNull()
        expect(offeredStatusWord(entry('refused'))).toBe('not_approved')
        expect(offeredStatusWord(entry('setting_up', { inReview: true }))).toBe('under_review')
        expect(offeredStatusWord(entry('pending'))).toBeNull()
        expect(offeredStatusWord(undefined)).toBeNull()
    })
})

describe('heldAccountWord: a standing account the user holds', () => {
    it('reads its own status', () => {
        expect(heldAccountWord('active', entry('setting_up'))).toBe('available')
        expect(heldAccountWord('retiring', undefined)).toBe('available')
        expect(heldAccountWord('revoked', entry('on'))).toBe('closed')
        expect(heldAccountWord('revoked', entry('refused'))).toBe('closed')
        expect(heldAccountWord('unavailable', entry('on'))).toBe('not_available')
    })

    it('adds what the provider asks while the account is opened', () => {
        expect(heldAccountWord('provisioning', entry('on'))).toBe('getting_ready')
        expect(heldAccountWord('provisioning', entry('setting_up'))).toBe('getting_ready')
        expect(heldAccountWord('provisioning', entry('setting_up', { inReview: true }))).toBe('under_review')
        expect(heldAccountWord('provisioning', entry('action_required', { action: 'x' }))).toBe('action_needed')
        expect(heldAccountWord('provisioning', entry('refused'))).toBe('not_approved')
        expect(heldAccountWord('provisioning', entry('pending'))).toBe('getting_ready')
        expect(heldAccountWord('provisioning', entry('ready', { offered: false }))).toBe('getting_ready')
    })
})

describe('routeWord: a route takes the same words', () => {
    it.each([
        ['ready', undefined, 'available'],
        ['ready', 'activate', 'available'],
        ['action_required', 'verify', 'not_set_up'],
        ['action_required', 'sumsub:x', 'action_needed'],
        ['pending', undefined, 'getting_ready'],
        ['paused', undefined, 'paused'],
        ['refused', undefined, 'not_approved'],
    ] as const)('%s (%s) reads %s', (state, action, word) => {
        expect(routeWord({ state, action })).toBe(word)
    })

    it('shows nothing without a route', () => {
        expect(routeWord(undefined)).toBeNull()
    })
})

describe('entryChip: what a tap on a bank row does', () => {
    it('follows the word', () => {
        expect(entryChip(entry('on'))).toBe('active')
        expect(entryChip(entry('setting_up'))).toBe('processing')
        expect(entryChip(entry('setting_up', { inReview: true }))).toBe('processing')
        expect(entryChip(entry('ready'))).toBe('unlock')
        expect(entryChip(entry('action_required', { action: 'verify' }))).toBe('unlock')
        expect(entryChip(entry('action_required', { action: 'sumsub:tax_identification_number' }))).toBe('attention')
        expect(entryChip(entry('refused', { action: 'identity' }))).toBe('attention')
        expect(entryChip(entry('refused', { reason: 'duplicate_account' }))).toBe('attention')
        expect(entryChip(entry('refused', { reason: 'provider_rejected' }))).toBe('notAvailable')
        expect(entryChip(entry('refused', { offered: false, action: 'identity' }))).toBe('notAvailable')
    })

    it('waits on a report not read yet, which has no word', () => {
        expect(entryChip(entry('pending'))).toBe('processing')
        expect(entryChip(entry('pending', { offered: false }))).toBe('notAvailable')
    })
})

// TASK-25921: the Bridge waitlist is a refusal on the wire, but nobody said no and nobody can act
describe('the Bridge waitlist', () => {
    const WAITLIST = entry('refused', {
        reason: 'bank_waitlist',
        message: "You're on the waitlist for bank accounts. We'll tell you when yours is ready.",
        offered: true,
    })

    it('reads Waitlist, never Not approved', () => {
        expect(statusWord(WAITLIST)).toBe('waitlist')
        expect(offeredStatusWord(WAITLIST)).toBe('waitlist')
    })

    it('a row the waitlist holds is closed, so its tap explains it', () => {
        expect(entryChip(WAITLIST)).toBe('notAvailable')
    })

    it('an account the user holds keeps its own status', () => {
        expect(heldAccountWord('active', WAITLIST)).toBe('available')
        expect(heldAccountWord('provisioning', WAITLIST)).toBe('getting_ready')
    })

    it('a region rule still wins: not offered reads Not available', () => {
        expect(statusWord({ ...WAITLIST, offered: false })).toBe('not_available')
    })
})
