import {
    normalizeResidence,
    normalizeUserProfile,
    approvedResidenceCountry,
    residenceMoveOf,
    residenceSupportOnly,
} from '../residence-profile'
import type { UserProfileWire } from '../residence-profile'

test('a pending replacement keeps the verified country active and preserves the true second jurisdiction', () => {
    const residence = normalizeResidence({
        verified: 'PT',
        declared: 'PT',
        pending: 'ES',
        pendingStatus: 'REVIEW_PENDING',
        pendingSecond: null,
        declaredSecond: 'BR',
    })
    expect(residence).toEqual({
        verified: { country: 'PT', status: 'CHANGE_REQUESTED', updatedAt: null },
        declared: { country: 'ES', status: 'REVIEW_PENDING', updatedAt: null, secondCountry: null },
        secondaryDeclaredCountry: 'BR',
    })
    // the approved country stays the residence while a move is on file
    expect(approvedResidenceCountry(residence)).toBe('PT')
})
test('a failed proposal preserves the verified residence without showing an active change', () => {
    const residence = normalizeResidence({ verified: 'PT', declared: 'PT', pending: 'ES', pendingStatus: 'REJECTED' })
    expect(residence?.verified?.status).toBe('VERIFIED')
    expect(residence?.declared?.status).toBe('REJECTED')
    expect(approvedResidenceCountry(residence)).toBe('PT')
})
test('empty verified country falls back to declaration and an explicit absent second country clears stale mirrors', () => {
    expect(normalizeResidence({ verified: '', declared: 'ES', declaredSecond: null })).toEqual({
        verified: null,
        declared: { country: 'ES', status: 'UNVERIFIED', updatedAt: null, secondCountry: null },
        secondaryDeclaredCountry: null,
    })
    expect(
        normalizeResidence({ verified: null, declared: null, declaredSecond: null })?.secondaryDeclaredCountry
    ).toBeNull()
})
test('the compact model passes through unchanged and no legacy fields reach consumers', () => {
    const compact = {
        verified: { country: 'PT', status: 'VERIFIED' as const, updatedAt: null },
        declared: null,
        secondaryDeclaredCountry: null,
    }
    expect(normalizeResidence(compact)).toBe(compact)
    const profile = normalizeUserProfile({
        residence: { verified: 'PT', declared: 'PT', pending: null },
    } as UserProfileWire)
    expect(Object.keys(profile.residence!)).toEqual(['verified', 'declared'])
})
test('a declared residence is not an approved one', () => {
    expect(approvedResidenceCountry(normalizeResidence({ verified: null, declared: 'ES' }))).toBeNull()
    expect(approvedResidenceCountry(undefined)).toBeNull()
})

// TASK-25678 C10: the API refuses a residence write after any first approval, also one with no verified country.
test('only support changes a residence that is approved, or that the API marks support-only', () => {
    expect(residenceSupportOnly(normalizeResidence({ verified: 'PT', declared: 'PT' }))).toBe(true)
    const declaredOnly = normalizeResidence({ verified: null, declared: 'PT' })
    expect(residenceSupportOnly(declaredOnly)).toBe(false)
    expect(residenceSupportOnly(declaredOnly && { ...declaredOnly, supportOnly: true })).toBe(true)
    expect(residenceSupportOnly(undefined)).toBe(false)
})

// TASK-25678 C11: the move support opened shows in the note while Sumsub reviews it, or after it refused it.
test('a move is in review while it is open, refused after a refusal, and nothing otherwise', () => {
    // Chip on 03669adfd: before a document is sent the move is not under review, it waits for the user.
    const open = normalizeResidence({ verified: 'PT', declared: 'PT', pending: 'ES', pendingStatus: 'COLLECTING' })
    expect(residenceMoveOf(open)).toEqual({ country: 'ES', state: 'waiting' })
    const requested = normalizeResidence({ verified: 'PT', declared: 'PT', pending: 'ES' })
    expect(residenceMoveOf(requested)).toEqual({ country: 'ES', state: 'waiting' })
    const review = normalizeResidence({
        verified: 'PT',
        declared: 'PT',
        pending: 'ES',
        pendingStatus: 'REVIEW_PENDING',
    })
    expect(residenceMoveOf(review)).toEqual({ country: 'ES', state: 'in_review' })
    for (const pendingStatus of ['REJECTED', 'BLOCKED']) {
        const refused = normalizeResidence({ verified: 'PT', declared: 'PT', pending: 'ES', pendingStatus })
        expect(residenceMoveOf(refused)).toEqual({ country: 'ES', state: 'refused' })
    }
    expect(residenceMoveOf(normalizeResidence({ verified: 'PT', declared: 'ES' }))).toBeNull()
    expect(residenceMoveOf(normalizeResidence({ verified: 'PT', declared: 'PT' }))).toBeNull()
    expect(residenceMoveOf(normalizeResidence({ verified: null, declared: 'ES' }))).toBeNull()
})
