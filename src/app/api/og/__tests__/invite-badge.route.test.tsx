import { render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import type { NextRequest } from 'next/server'
import { GET } from '../route'
import { InviteCardOG } from '@/components/og/InviteCardOG'

// the card ImageResponse would rasterize; the test keeps the element it was given
jest.mock('next/og', () => ({
    ImageResponse: class {
        constructor(public element: ReactElement) {}
    },
}))
// jsdom has no fetch Request, which next/server needs at import; the route uses it only on a font failure
jest.mock('next/server', () => ({ NextResponse: class {} }))
const mockGetByUsername = jest.fn()
jest.mock('@/services/users', () => ({ usersApi: { getByUsername: (name: string) => mockGetByUsername(name) } }))
jest.mock('@/lib/hosting/get-origin', () => ({ __esModule: true, default: async () => 'https://peanut.me' }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const betaTester = { code: 'BETA_TESTER', name: 'Beta Tester', iconUrl: '/badges/beta_tester.svg' }

async function renderInviteCard(query: string) {
    const response = (await GET({
        url: `https://peanut.me/api/og?isInvite=true&username=konrad&${query}`,
    } as NextRequest)) as unknown as { element: ReactElement }
    render(response.element)
}

describe('/api/og invite card with a shared badge (TASK-25435)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockGetByUsername.mockResolvedValue({ username: 'konrad', badges: [betaTester] })
    })

    it('shows the badge art and "<user> earned <badge> on" for a badge the inviter holds', async () => {
        await renderInviteCard('badge=BETA_TESTER')

        expect(screen.getByText('konrad')).toBeInTheDocument()
        expect(screen.getByText('earned Beta Tester on')).toBeInTheDocument()
        expect(screen.getByAltText('Beta Tester')).toHaveAttribute('src', 'https://peanut.me/badges/beta_tester.svg')
        expect(screen.queryByAltText('Peanut icon')).not.toBeInTheDocument()
        expect(screen.getByAltText('Peanut logo')).toBeInTheDocument()
    })

    it('takes the name from the profile and ignores a name in the url', async () => {
        await renderInviteCard('badge=BETA_TESTER&badgeName=Free%20money')

        expect(screen.getByText('earned Beta Tester on')).toBeInTheDocument()
        expect(screen.queryByText(/Free money/)).not.toBeInTheDocument()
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
        expect(screen.queryByText(/earned/)).not.toBeInTheDocument()
    })
})

describe('InviteCardOG', () => {
    it('renders the plain invite without a badge', () => {
        render(<InviteCardOG username="mike" scribbleSrc="/s.svg" iconSrc="/i.svg" logoSrc="/l.svg" />)

        expect(screen.getByText('is inviting you to join')).toBeInTheDocument()
        expect(screen.getByAltText('Peanut icon')).toHaveAttribute('src', '/i.svg')
    })
})
