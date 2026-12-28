/** @jest-environment node */
// the one rule both native shells use to pick the inviter after an install (TASK-25291)
import { handoffInviteCode, handoffOutranks } from '@/utils/invite-handoff'

describe('handoffInviteCode', () => {
    it('normalizes a username or invite code', () => {
        expect(handoffInviteCode(' @Alice ')).toBe('alice')
        expect(handoffInviteCode('ALICEINVITESYOU123')).toBe('aliceinvitesyou123')
        // qr codes with a trailing ? and the spaced legacy shape the api still resolves
        expect(handoffInviteCode('alice?')).toBe('alice')
        expect(handoffInviteCode('ALICE INVITES YOU')).toBe('aliceinvitesyou')
    })

    it('keeps the legacy badge codes the api still serves (legacy-invite-acquisition.ts)', () => {
        expect(handoffInviteCode('touched_grass')).toBe('touched_grass')
        expect(handoffInviteCode('IRL_NOMADS')).toBe('irl_nomads')
    })

    it('keeps older usernames with a dot or a dash, which signup no longer allows but some inviters still have', () => {
        expect(handoffInviteCode('ana.b')).toBe('ana.b')
        expect(handoffInviteCode('Ana-B')).toBe('ana-b')
    })

    it('rejects anything that is not an invite code, so no email, phone or url becomes an inviter', () => {
        for (const raw of [
            'alice@example.com',
            '+5511999999999',
            'https://peanut.me/alice',
            'a/b',
            '',
            '   ',
            'a'.repeat(65),
        ])
            expect(handoffInviteCode(raw)).toBeNull()
        for (const raw of [undefined, null, 42, {}]) expect(handoffInviteCode(raw)).toBeNull()
    })
})

describe('handoffOutranks', () => {
    it('ranks a deep link over the install referrer, the clipboard and a stored value', () => {
        expect(handoffOutranks('deep_link', 'install_referrer')).toBe(true)
        expect(handoffOutranks('install_referrer', 'clipboard')).toBe(true)
        expect(handoffOutranks('clipboard', 'stored')).toBe(true)
        expect(handoffOutranks('clipboard', 'typed')).toBe(true)
        expect(handoffOutranks('install_referrer', 'deep_link')).toBe(false)
        expect(handoffOutranks('clipboard', 'install_referrer')).toBe(false)
    })

    it('lets a newer hand-off of the same source replace the older one, and fills an empty stash', () => {
        expect(handoffOutranks('deep_link', 'deep_link')).toBe(true)
        expect(handoffOutranks('clipboard', null)).toBe(true)
    })
})
