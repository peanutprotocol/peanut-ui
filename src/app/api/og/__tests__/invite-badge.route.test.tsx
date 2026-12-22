import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import type { NextRequest } from 'next/server'
import { GET } from '../route'
import { InviteCardOG } from '@/components/og/InviteCardOG'
import { PEANUT_API_URL } from '@/constants/general.consts'

// the card ImageResponse would rasterize; the test keeps the element it was given
jest.mock('next/og', () => ({
    ImageResponse: class {
        constructor(
            public element: ReactElement,
            public options: { headers?: Record<string, string> }
        ) {}
    },
}))
// jsdom has no fetch Request, which next/server needs at import; the route uses it only on a font failure
jest.mock('next/server', () => ({ NextResponse: class {} }))
const mockGetByUsername = jest.fn()
jest.mock('@/services/users', () => ({ usersApi: { getByUsername: (name: string) => mockGetByUsername(name) } }))
jest.mock('@/lib/hosting/get-origin', () => ({ __esModule: true, default: async () => 'https://peanut.me' }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
// DEV_TOOLS_ENABLED is true on dev and preview builds and false on a production build
let mockDevTools = false
jest.mock('@/constants/dev-tools.consts', () => ({
    get DEV_TOOLS_ENABLED() {
        return mockDevTools
    },
}))

const betaIconUrl = `${PEANUT_API_URL}/badges/art/beta_tester.09487e5b3f85.svg`
const betaTester = { code: 'BETA_TESTER', name: 'Beta Tester', iconUrl: betaIconUrl }

type CapturedResponse = { element: ReactElement; options: { headers?: Record<string, string> } }

async function renderInviteCard(query: string) {
    const response = (await GET({
        url: `https://peanut.me/api/og?isInvite=true&username=konrad&${query}`,
    } as NextRequest)) as unknown as CapturedResponse
    render(response.element)
    return response
}

describe('/api/og invite card with a shared badge (TASK-25435)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges: [betaTester] })
    })

    // S-8 option A: today's card stays whole and the badge sits on it as a sticker; the link title names the badge
    it("keeps today's invite card and adds the badge art as a sticker on the top right corner", async () => {
        await renderInviteCard('badge=BETA_TESTER')

        expect(screen.getByText('konrad')).toBeInTheDocument()
        expect(screen.getByText('is inviting you to join')).toBeInTheDocument()
        expect(screen.queryByText(/earned/)).not.toBeInTheDocument()
        expect(screen.getByAltText('Peanut icon')).toBeInTheDocument()
        expect(screen.getByAltText('Peanut logo')).toBeInTheDocument()
        const sticker = screen.getByAltText('Beta Tester')
        expect(sticker).toHaveAttribute('src', betaIconUrl)
        expect(sticker).toHaveAttribute('width', '196')
        expect(sticker).toHaveAttribute('height', '196')
        expect(sticker.style.position).toBe('absolute')
        expect(sticker.style.top).not.toBe('')
        expect(sticker.style.right).not.toBe('')
        expect(sticker.style.transform).toBe('rotate(10deg)')
    })

    it('takes the name from the profile and ignores a name in the url', async () => {
        await renderInviteCard('badge=BETA_TESTER&badgeName=Free%20money')

        expect(screen.getByAltText('Beta Tester')).toBeInTheDocument()
        expect(screen.queryByAltText(/Free money/)).not.toBeInTheDocument()
    })

    it.each([
        ['badge=constructor', [betaTester]],
        ['badge=__proto__', [betaTester]],
        ['badge=NOT_A_BADGE', [betaTester]],
        ['badge=BETA_TESTER', [{ ...betaTester, isActive: false }]],
        ['badge=BETA_TESTER', []],
        ['badgeName=Beta%20Tester', [betaTester]],
    ])('keeps the plain invite card for %s', async (query, badges) => {
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges })

        await renderInviteCard(query)

        expect(screen.getByText('is inviting you to join')).toBeInTheDocument()
        expect(screen.getByAltText('Peanut icon')).toBeInTheDocument()
        expect(screen.queryByAltText('Beta Tester')).not.toBeInTheDocument()
    })
})

describe('/api/og invite card caching (TASK-25435)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges: [betaTester] })
    })

    it('caches a badge card briefly, because it reads live profile data', async () => {
        const response = await renderInviteCard('badge=BETA_TESTER')
        expect(response.options.headers).toEqual({ 'Cache-Control': 'public, max-age=300, s-maxage=300' })
    })

    it.each([
        ['a rejected code', 'badge=constructor'],
        ['an unknown code', 'badge=NOT_A_BADGE'],
    ])('does not cache %s', async (_case, query) => {
        const response = await renderInviteCard(query)
        expect(response.options.headers).toEqual({ 'Cache-Control': 'no-store' })
    })

    it('does not cache an ended badge', async () => {
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges: [{ ...betaTester, isActive: false }] })
        const response = await renderInviteCard('badge=BETA_TESTER')
        expect(response.options.headers).toEqual({ 'Cache-Control': 'no-store' })
    })

    it('does not cache when the profile lookup fails', async () => {
        mockGetByUsername.mockRejectedValue(new Error('down'))
        const response = await renderInviteCard('badge=BETA_TESTER')
        expect(response.options.headers).toEqual({ 'Cache-Control': 'no-store' })
        expect(screen.getByText('is inviting you to join')).toBeInTheDocument()
    })

    it("keeps today's caching for the plain card", async () => {
        const response = await renderInviteCard('')
        expect(response.options.headers).toBeUndefined()
    })
})

describe('/api/og invite card with the demo badges (round 6 X3)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        // no live user holds anything: only the demo badges can put a sticker on the card
        mockGetByUsername.mockRejectedValue(new Error('no such user'))
    })
    afterEach(() => {
        mockDevTools = false
    })

    it('draws the demo user’s badge outside production, with no profile lookup', async () => {
        mockDevTools = true
        await renderInviteCard('badge=BETA_TESTER&demoBadges=true')

        expect(mockGetByUsername).not.toHaveBeenCalled()
        expect(screen.getByAltText('Beta Tester')).toHaveAttribute('src', betaIconUrl)
    })

    it('still checks the badge against the demo user’s list', async () => {
        mockDevTools = true
        await renderInviteCard('badge=NOT_A_BADGE&demoBadges=true')

        expect(screen.queryByAltText('Beta Tester')).not.toBeInTheDocument()
        expect(screen.getByText('is inviting you to join')).toBeInTheDocument()
    })

    it('ignores the param on a production build and reads the live profile', async () => {
        mockDevTools = false
        await renderInviteCard('badge=BETA_TESTER&demoBadges=true')

        expect(mockGetByUsername).toHaveBeenCalledWith('konrad')
        expect(screen.queryByAltText('Beta Tester')).not.toBeInTheDocument()
        expect(screen.getByText('is inviting you to join')).toBeInTheDocument()
    })
})

describe('InviteCardOG', () => {
    it('renders the plain invite without a badge', () => {
        render(<InviteCardOG username="mike" scribbleSrc="/s.svg" iconSrc="/i.svg" logoSrc="/l.svg" />)

        expect(screen.getByText('is inviting you to join')).toBeInTheDocument()
        expect(screen.getByAltText('Peanut icon')).toHaveAttribute('src', '/i.svg')
    })
})
