/** @jest-environment node */
// the one rule both native shells use to pick the inviter after an install (TASK-25291)
import { handoffInviteCode, resolveInviteHandoff } from '@/utils/invite-handoff'

describe('handoffInviteCode', () => {
    it('normalizes a username or invite code', () => {
        expect(handoffInviteCode(' @Alice ')).toBe('alice')
        expect(handoffInviteCode('ALICEINVITESYOU123')).toBe('aliceinvitesyou123')
        // qr codes with a trailing ? and the spaced legacy shape the api still resolves
        expect(handoffInviteCode('alice?')).toBe('alice')
        expect(handoffInviteCode('ALICE INVITES YOU')).toBe('aliceinvitesyou')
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

describe('resolveInviteHandoff', () => {
    const all = { deep_link: 'dana', install_referrer: 'rita', clipboard: 'clara', stored: 'stella' }

    it('takes the deep link first, then the install referrer, the clipboard and the stored value', () => {
        expect(resolveInviteHandoff(all)).toEqual({ code: 'dana', source: 'deep_link' })
        expect(resolveInviteHandoff({ ...all, deep_link: undefined })).toEqual({
            code: 'rita',
            source: 'install_referrer',
        })
        expect(resolveInviteHandoff({ clipboard: 'clara', stored: 'stella' })).toEqual({
            code: 'clara',
            source: 'clipboard',
        })
        expect(resolveInviteHandoff({ stored: 'stella' })).toEqual({ code: 'stella', source: 'stored' })
    })

    it('skips a malformed candidate instead of letting it hide a valid weaker one', () => {
        expect(resolveInviteHandoff({ deep_link: 'not an invite!', install_referrer: 'rita' })).toEqual({
            code: 'rita',
            source: 'install_referrer',
        })
    })

    it('answers null when no source carries an inviter', () => {
        expect(resolveInviteHandoff({})).toBeNull()
        expect(resolveInviteHandoff({ deep_link: '', clipboard: 'x@y.z', stored: '' })).toBeNull()
    })
})
