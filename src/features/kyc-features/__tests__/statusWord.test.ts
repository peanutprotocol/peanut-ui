import type { FeatureReportEntry } from '@/types/capabilities'
import { entryChip, heldAccountWord, routeWord, statusWord, unheldAccountWord } from '../report'

const entry = (state: FeatureReportEntry['state'], more: Partial<FeatureReportEntry> = {}): FeatureReportEntry => ({
    state,
    ...more,
})

describe('statusWord: the state mapping of spec section 3', () => {
    it.each([
        ['on', {}, 'available'],
        ['setting_up', {}, 'getting_ready'],
        ['setting_up', { inReview: false }, 'getting_ready'],
        ['setting_up', { inReview: true }, 'under_review'],
        ['pending', {}, 'under_review'],
        ['action_required', { action: 'sumsub:address_of_residence' }, 'action_needed'],
        ['action_required', { action: 'bridge-hosted:x' }, 'action_needed'],
        ['refused', { reason: 'provider_rejected' }, 'not_approved'],
        ['refused', { reason: 'provider_rejected', offered: true }, 'not_approved'],
        ['ready', {}, 'not_set_up'],
        ['ready', { action: 'activate' }, 'not_set_up'],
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
    })

    it('reads an entry the ID check holds as not set up, never "Action needed"', () => {
        expect(statusWord(entry('action_required', { action: 'verify' }))).toBe('not_set_up')
        expect(statusWord(entry('action_required', { action: 'verify', reason: 'identity_in_review' }))).toBe(
            'not_set_up'
        )
    })

    it('shows nothing for an entry not offered where the user lives', () => {
        expect(statusWord(entry('refused', { offered: false, reason: 'local_residence_unsupported' }))).toBeNull()
        // offered wins over the state
        expect(statusWord(entry('ready', { offered: false }))).toBeNull()
    })

    it('falls back to the residence reason on an API that sends no offered', () => {
        expect(statusWord(entry('refused', { reason: 'local_residence_unsupported' }))).toBeNull()
        expect(statusWord(entry('refused', { reason: 'local_served_elsewhere' }))).toBeNull()
        expect(statusWord(entry('refused', { reason: 'manteca_account_rejected' }))).toBe('not_approved')
    })

    it('shows nothing for no entry', () => {
        expect(statusWord(undefined)).toBeNull()
    })
})

describe('heldAccountWord: a standing account the user holds', () => {
    it('reads its own status', () => {
        expect(heldAccountWord('active', entry('setting_up'))).toBe('available')
        expect(heldAccountWord('retiring', undefined)).toBe('available')
        expect(heldAccountWord('revoked', entry('on'))).toBe('not_approved')
        expect(heldAccountWord('unavailable', entry('on'))).toBe('not_approved')
    })

    it('adds what the provider asks while the account is opened', () => {
        expect(heldAccountWord('provisioning', entry('on'))).toBe('getting_ready')
        expect(heldAccountWord('provisioning', entry('setting_up', { inReview: true }))).toBe('under_review')
        expect(heldAccountWord('provisioning', entry('action_required', { action: 'x' }))).toBe('action_needed')
        expect(heldAccountWord('provisioning', entry('refused'))).toBe('not_approved')
    })
})

describe('unheldAccountWord: an account the user does not hold', () => {
    it('reads an approved currency as not set up: no account exists yet', () => {
        expect(unheldAccountWord(entry('on'))).toBe('not_set_up')
        expect(unheldAccountWord(entry('setting_up', { inReview: true }))).toBe('under_review')
        expect(unheldAccountWord(entry('refused', { offered: false }))).toBeNull()
    })
})

describe('routeWord: a route takes the same words', () => {
    it.each([
        ['ready', undefined, 'available'],
        ['ready', 'activate', 'available'],
        ['action_required', 'verify', 'not_set_up'],
        ['action_required', 'sumsub:x', 'action_needed'],
        ['pending', undefined, 'getting_ready'],
        ['paused', undefined, 'getting_ready'],
        ['refused', undefined, 'not_approved'],
    ] as const)('%s (%s) reads %s', (state, action, word) => {
        expect(routeWord({ state, action })).toBe(word)
    })

    it('shows nothing without a route', () => {
        expect(routeWord(undefined)).toBeNull()
    })
})

describe('entryChip reads the word', () => {
    it('maps each word to its Money settings chip', () => {
        expect(entryChip(entry('on'))).toBe('active')
        expect(entryChip(entry('setting_up'))).toBe('processing')
        expect(entryChip(entry('pending'))).toBe('processing')
        expect(entryChip(entry('ready'))).toBe('unlock')
        expect(entryChip(entry('action_required', { action: 'verify' }))).toBe('unlock')
        expect(entryChip(entry('action_required', { action: 'sumsub:tax_identification_number' }))).toBe('attention')
        expect(entryChip(entry('refused', { action: 'identity' }))).toBe('attention')
        expect(entryChip(entry('refused', { reason: 'duplicate_account' }))).toBe('attention')
        expect(entryChip(entry('refused', { reason: 'provider_rejected' }))).toBe('notAvailable')
        expect(entryChip(entry('refused', { offered: false, action: 'identity' }))).toBe('notAvailable')
    })
})
