import { PEANUT_API_URL } from '@/constants/general.consts'
import { generateMetadata } from '../page'

// the network edges only: the invite lookup and the inviter's public profile
const mockValidateInviteCode = jest.fn()
const mockGetByUsername = jest.fn()
jest.mock('@/app/actions/invites', () => ({
    validateInviteCode: (code: string) => mockValidateInviteCode(code),
}))
jest.mock('@/services/users', () => ({ usersApi: { getByUsername: (name: string) => mockGetByUsername(name) } }))
jest.mock('@/lib/hosting/get-origin', () => ({ __esModule: true, default: async () => 'https://peanut.me' }))
jest.mock('@/components/Invites/InvitesPage', () => ({ __esModule: true, default: () => null }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const betaTester = {
    code: 'BETA_TESTER',
    name: 'Beta Tester',
    iconUrl: `${PEANUT_API_URL}/badges/art/beta_tester.09487e5b3f85.svg`,
}

async function metadataFor(search: Record<string, string>) {
    const metadata = await generateMetadata({
        params: Promise.resolve({}),
        searchParams: Promise.resolve(search),
    })
    const images = metadata.openGraph?.images as Array<{ url: string }>
    return { title: metadata.title, twitterTitle: metadata.twitter?.title, image: new URL(images[0].url) }
}

describe('invite link preview (TASK-25435)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockValidateInviteCode.mockResolvedValue({
            data: { success: true, onboardingResolved: true, attributionResolved: true, username: 'konrad' },
        })
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges: [betaTester] })
    })

    it('names the badge in the title and asks the image for it, for a badge the inviter holds', async () => {
        const preview = await metadataFor({ code: 'konrad', badge: 'beta_tester' })

        expect(preview.title).toBe('konrad earned the Beta Tester badge on Peanut')
        expect(preview.twitterTitle).toBe('konrad earned the Beta Tester badge on Peanut')
        expect(preview.image.pathname).toBe('/api/og')
        expect(preview.image.searchParams.get('badge')).toBe('BETA_TESTER')
        expect(preview.image.searchParams.has('badgeName')).toBe(false)
        expect(mockGetByUsername).toHaveBeenCalledWith('konrad')
    })

    it.each([
        ['an unknown code', 'not_a_badge', [betaTester]],
        ['a hidden badge (the api leaves it out of the profile)', 'shhhhh', [betaTester]],
        ['an ended badge', 'beta_tester', [{ ...betaTester, isActive: false }]],
        ['a badge with no preview art', 'future_badge', [{ ...betaTester, code: 'FUTURE_BADGE', iconUrl: null }]],
        ['a prototype key', 'constructor', [betaTester]],
    ])("keeps today's preview for %s", async (_case, badge, badges) => {
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges })

        const preview = await metadataFor({ code: 'konrad', badge })

        expect(preview.title).toBe('konrad invited you to join Peanut')
        expect(preview.image.searchParams.has('badge')).toBe(false)
        expect(preview.image.searchParams.get('isInvite')).toBe('true')
    })

    it("keeps today's preview when the profile lookup fails", async () => {
        mockGetByUsername.mockRejectedValue(new Error('down'))

        const preview = await metadataFor({ code: 'konrad', badge: 'beta_tester' })

        expect(preview.title).toBe('konrad invited you to join Peanut')
    })

    it('names nobody for the company code and keeps the default image', async () => {
        mockValidateInviteCode.mockResolvedValue({
            data: {
                success: true,
                onboardingResolved: true,
                attributionResolved: true,
                username: 'squirrel',
                isSystemInvite: true,
            },
        })

        const metadata = await generateMetadata({
            params: Promise.resolve({}),
            searchParams: Promise.resolve({ code: 'SQUIRRELINVITESYOU' }),
        })

        expect(metadata.title).toBe('Get the Peanut app')
        expect(metadata.description).toMatch(/^Join Peanut/)
        expect(JSON.stringify(metadata)).not.toMatch(/squirrel/i)
        expect(metadata.openGraph?.images).toEqual([expect.objectContaining({ url: '/metadata-img.png' })])
    })

    it('never looks up a profile for a plain invite', async () => {
        const preview = await metadataFor({ code: 'konrad' })

        expect(preview.title).toBe('konrad invited you to join Peanut')
        expect(mockGetByUsername).not.toHaveBeenCalled()
    })
})
