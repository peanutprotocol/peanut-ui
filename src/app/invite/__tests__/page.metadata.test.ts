/** @jest-environment node */
import { PEANUT_API_URL } from '@/constants/general.consts'
import { openCard } from '@/features/social-preview/seal'
import { generateMetadata } from '../page'

// the network edge only: the inviter's public profile
const mockGetByUsername = jest.fn()
jest.mock('@/services/users', () => ({
    usersApi: { getByUsername: (name: string, init: unknown) => mockGetByUsername(name, init) },
}))
jest.mock('@/components/Invites/InvitesPage', () => ({ __esModule: true, default: () => null }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const betaTester = {
    code: 'BETA_TESTER',
    name: 'Beta Tester',
    iconUrl: `${PEANUT_API_URL}/badges/art/beta_tester.09487e5b3f85.svg`,
}

async function metadataFor(search: Record<string, string>) {
    const metadata = await generateMetadata({ searchParams: Promise.resolve(search) })
    const [image] = metadata.openGraph?.images as Array<{ url: string }>
    const [twitterImage] = metadata.twitter?.images as Array<{ url: string }>
    const url = new URL(image.url, 'https://peanut.me')
    const audience = url.pathname === '/api/og/card' ? 'card' : 'page'
    return {
        title: metadata.title,
        twitterTitle: metadata.twitter?.title,
        twitterImage: twitterImage.url,
        image: image.url,
        spec: openCard(url.searchParams.get('t') ?? '', audience),
    }
}

describe('invite link preview', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges: [betaTester], initiatorLocale: null })
    })

    it('draws I1 from the inviter’s public profile, as a person card', async () => {
        const preview = await metadataFor({ code: 'konrad' })

        expect(preview.title).toBe('konrad invites you to Peanut')
        expect(preview.twitterTitle).toBe(preview.title)
        expect(preview.image).toMatch(/^\/api\/og\/card\?t=/)
        expect(preview.twitterImage).toBe(preview.image)
        expect(preview.spec).toMatchObject({ t: 'invite', locale: 'en', intro: 'konrad invites you to' })
        expect(mockGetByUsername).toHaveBeenCalledTimes(1)
    })

    it('draws I4 for a shared badge the inviter holds, and names it in the title', async () => {
        const preview = await metadataFor({ code: 'konrad', badge: 'beta_tester' })

        expect(preview.title).toBe('konrad unlocked Beta Tester on Peanut')
        expect(preview.spec).toMatchObject({
            t: 'badge',
            badgeArt: 'badge:beta_tester.09487e5b3f85.svg',
            badgeName: 'Beta Tester',
        })
    })

    it('speaks the inviter’s language, not the viewer’s', async () => {
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges: [], initiatorLocale: 'es-AR' })

        const preview = await metadataFor({ code: 'konrad' })

        expect(preview.title).toBe('konrad te invita a Peanut')
        expect(preview.spec).toMatchObject({ t: 'invite', locale: 'es-AR', cta: 'Tocá para sumarte' })
    })

    // every fallback is the sealed English site default
    it.each<[string, Record<string, string>, () => void]>([
        [
            'the profile read fails',
            { code: 'konrad' },
            () => {
                mockGetByUsername.mockRejectedValue(new Error('down'))
            },
        ],
        ['the link has no code', {}, () => undefined],
    ])('draws the English site default when %s', async (_case, search, arrange) => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
        arrange()

        const preview = await metadataFor(search)

        expect(preview.title).toBe('Peanut')
        expect(preview.image).toMatch(/^\/api\/og\/page\?t=/)
        expect(preview.spec).toMatchObject({ t: 'default', locale: 'en' })
        warn.mockRestore()
    })
})
