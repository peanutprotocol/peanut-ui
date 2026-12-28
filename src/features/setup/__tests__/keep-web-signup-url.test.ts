/** @jest-environment jsdom */
import { BASE_URL } from '@/constants/general.consts'
import {
    badgeCampaignsFromSearchParams,
    getPendingBadgeCampaigns,
    queuePendingBadgeCampaigns,
} from '@/components/Invites/badge-campaign-context'
import { consumePostAuthRedirect } from '@/services/post-auth-redirect'
import { EInviteType } from '@/services/services.types'
import { setRedirectUrl } from '@/utils/general.utils'
import { handoffInviteCode } from '@/utils/invite-handoff'
import {
    INVITE_TYPE_PARAM,
    readInviteCode,
    readInviteIntent,
    readInviteType,
    stashAcquisitionInvite,
    stashInvite,
} from '@/utils/invite-stash'
import { keepWebSignupUrl } from '../keep-web-signup-url'

const HATCH = `${BASE_URL}/setup?keep-web=walnut-still-cracks`

/** A browser that shares nothing with the app: no localStorage, no cookies. */
function freshBrowser() {
    localStorage.clear()
    for (const cookie of document.cookie.split(';')) {
        const name = cookie.split('=')[0].trim()
        if (name) document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/`
    }
}

/** What /setup and the post-signup redirect do with the link's params (setup/page.tsx, useAccountSetup). */
function restoreAsSetupDoes(url: string) {
    const params = new URL(url).searchParams
    const code = params.get('code')
    const type =
        params.get(INVITE_TYPE_PARAM) === EInviteType.PAYMENT_LINK ? EInviteType.PAYMENT_LINK : EInviteType.DIRECT
    const invite = handoffInviteCode(code)
    if (invite) stashInvite(invite, type, 'deep_link')
    stashAcquisitionInvite(params.get('acq_invite'))
    const campaigns = badgeCampaignsFromSearchParams(params)
    if (campaigns.length > 0) queuePendingBadgeCampaigns(campaigns, 30)
    return consumePostAuthRedirect(params.get('redirect_uri'))
}

beforeEach(() => {
    freshBrowser()
    window.history.replaceState({}, '', '/setup')
})

describe('keepWebSignupUrl (TASK-24498)', () => {
    it('carries the invite, the badge campaigns and the return path into a fresh browser session', () => {
        stashInvite('alice', EInviteType.PAYMENT_LINK)
        queuePendingBadgeCampaigns(['nita', 'bug_whisperer'])
        window.history.replaceState({}, '', `/setup?redirect_uri=${encodeURIComponent('/add-money')}`)

        const url = keepWebSignupUrl()
        freshBrowser()
        expect(readInviteCode()).toBe('')
        expect(getPendingBadgeCampaigns()).toEqual([])

        expect(url.startsWith(`${HATCH}&`)).toBe(true)
        const redirect = restoreAsSetupDoes(url)
        expect(readInviteCode()).toBe('alice')
        // The referral edge and invite_acceptance record the type, so a payment-link invite stays one.
        expect(readInviteType()).toBe(EInviteType.PAYMENT_LINK)
        expect(getPendingBadgeCampaigns()).toEqual(['nita', 'bug_whisperer'])
        expect(redirect).toMatchObject({ destination: '/add-money', source: 'explicit' })
    })

    it('carries a DIRECT invite as a bare code', () => {
        stashInvite('bob', EInviteType.DIRECT)

        expect(keepWebSignupUrl()).toBe(`${HATCH}&code=bob`)
    })

    it.each([
        ['bobby', 'bobby'],
        ['john.doe', 'john.doe'],
        ['alice invites you', 'aliceinvitesyou'],
    ])('carries "%s", typed with no invite link, so the browser credits "%s"', (typed, credited) => {
        const url = keepWebSignupUrl(typed)
        expect([...new URL(url).searchParams]).toEqual([
            ['keep-web', 'walnut-still-cracks'],
            ['code', typed],
        ])
        freshBrowser()
        restoreAsSetupDoes(url)
        expect(readInviteCode()).toBe(credited)
        expect(readInviteType()).toBe(EInviteType.DIRECT)
        expect(readInviteIntent()).toBe('explicit')
    })

    it('carries no code after Skip or a cleared field', () => {
        expect(keepWebSignupUrl('')).toBe(HATCH)
    })

    it.each([
        [
            'an invite link',
            () => stashInvite('alice', EInviteType.PAYMENT_LINK),
            '&code=alice&invite_type=PAYMENT_LINK',
        ],
        ['a passive link', () => stashAcquisitionInvite('creator'), '&acq_invite=creator'],
    ])('keeps the inviter of %s, with its own type and intent, over the typed one', (_case, arrange, query) => {
        arrange()
        expect(keepWebSignupUrl('bobby')).toBe(`${HATCH}${query}`)
    })

    it('keeps a passive tracked-link inviter passive in the browser', () => {
        stashAcquisitionInvite('creator')

        const url = keepWebSignupUrl()
        expect(url).toBe(`${HATCH}&acq_invite=creator`)
        freshBrowser()
        restoreAsSetupDoes(url)
        expect(readInviteCode()).toBe('creator')
        // An explicit stash would skip Log In and hide the invite step for an existing account.
        expect(readInviteIntent()).toBe('acquisition')
    })

    it('carries a stored deep-link destination when the URL names none', () => {
        setRedirectUrl('/request/abc', 'deep-link')

        expect(new URL(keepWebSignupUrl()).searchParams.get('redirect_uri')).toBe('/request/abc')
    })

    it.each([
        ['the page an earlier session ended on', () => setRedirectUrl('/profile', 'session-end')],
        [
            'an off-site destination',
            () => window.history.replaceState({}, '', '/setup?redirect_uri=https%3A%2F%2Fevil.example%2F'),
        ],
        [
            'a destination back into setup',
            () => window.history.replaceState({}, '', '/setup?redirect_uri=%2Fsetup%3Fstep%3Dsignup'),
        ],
    ])('carries no return path for %s', (_case, arrange) => {
        arrange()

        expect(keepWebSignupUrl()).toBe(HATCH)
    })
})
