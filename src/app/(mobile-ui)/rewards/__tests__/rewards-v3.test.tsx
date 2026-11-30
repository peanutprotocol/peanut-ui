jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, screen, within } from '@testing-library/react'
import type { RewardsResponse } from '@/services/rewards'
import { renderWithIntl } from '@/test-utils/intl'
import { REWARDS_EXAMPLE, REWARDS_NEW_INVITER, REWARDS_ONE_IN_REVIEW } from '@/features/rewards/v3/__fixtures__/rewards'

const mockGetRewards = jest.fn<Promise<RewardsResponse>, []>()
let mockFixture: string | null = null
let mockIOS = false

jest.mock('@/services/rewards', () => ({ getRewards: () => mockGetRewards() }))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => mockFixture }))
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isIOSNative: () => mockIOS,
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1', username: 'mike' } } }),
}))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
    usePathname: () => '/rewards',
}))
// the shared header pulls in the shell's banners; the title is all these tests read from it
jest.mock('@/components/Global/NavHeader', () => {
    return function MockNavHeader(p: { title?: string }) {
        return <h1>{p.title}</h1>
    }
})
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/features/rewards/RewardsPage', () => ({ RewardsPage: () => <div data-testid="todays-rewards" /> }))

import RewardsRoute from '../page'

function renderRoute(data: RewardsResponse) {
    mockGetRewards.mockResolvedValue(data)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return renderWithIntl(
        <QueryClientProvider client={client}>
            <RewardsRoute />
        </QueryClientProvider>
    )
}

beforeEach(() => {
    mockFixture = 'rewards-v3-example'
    mockIOS = false
    mockGetRewards.mockReset()
})

describe('/rewards behind REFERRAL_V3_REWARDS_SCREEN', () => {
    it("shows today's screen while the flag is off and no rewards-v3 fixture runs", () => {
        mockFixture = null
        renderRoute(REWARDS_EXAMPLE)
        expect(screen.getByTestId('todays-rewards')).toBeInTheDocument()
        expect(mockGetRewards).not.toHaveBeenCalled()
    })

    it("keeps today's screen for any other fixture", () => {
        mockFixture = 'rewards'
        renderRoute(REWARDS_EXAMPLE)
        expect(screen.getByTestId('todays-rewards')).toBeInTheDocument()
    })
})

describe('rewards-v3-example', () => {
    it('shows the balance, what is on the way and what expires, the season, every friend and old earnings', async () => {
        renderRoute(REWARDS_EXAMPLE)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$30')).toBeInTheDocument()
        expect(
            within(balance).getByText('$30 more on the way. $20 under review. $20 expires on Mar 5.')
        ).toBeInTheDocument()
        expect(screen.getByText('Navidad season')).toBeInTheDocument()
        expect(
            screen.getByText('Invite until Jan 7. $20 when a friend spends $100. Rewards arrive after review.')
        ).toBeInTheDocument()

        const sam = screen.getByTestId('rewards-friend-sam')
        expect(within(sam).getByText('Active · Next: $250 spent → +$10')).toBeInTheDocument()
        expect(within(sam).getByText('$20')).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-mia')).getByText('Under review')).toBeInTheDocument()
        expect(
            within(screen.getByTestId('rewards-friend-tom')).getByText('Signed up · Next: $100 spent → +$20')
        ).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-ben')).getByText('Dormant')).toBeInTheDocument()
        expect(screen.getByText('Earned from invites before Nov 30: $23.18.')).toBeInTheDocument()
    })

    it('shows no points and no progress bar', async () => {
        renderRoute(REWARDS_EXAMPLE)
        await screen.findByTestId('rewards-balance')
        expect(document.body.textContent).not.toMatch(/point|pts/i)
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    })

    it('opens the friend sheet with each fact once', async () => {
        renderRoute(REWARDS_EXAMPLE)
        fireEvent.click(await screen.findByTestId('rewards-friend-sam'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByText('Active')).toBeInTheDocument()
        expect(within(sheet).getByText('$100–$10k')).toBeInTheDocument()
        expect(within(sheet).getByText('$250 spent → +$10')).toBeInTheDocument()
        expect(within(sheet).getByText('$20')).toBeInTheDocument()
    })

    it('opens the "Under review" sheet from a row under review, with no wait time', async () => {
        renderRoute(REWARDS_EXAMPLE)
        fireEvent.click(await screen.findByTestId('rewards-friend-mia'))
        const sheet = await screen.findByTestId('rewards-under-review-sheet')
        expect(within(sheet).getByText('$20 under review')).toBeInTheDocument()
        expect(sheet.textContent).not.toMatch(/day|hour/i)
    })

    it('lists every Reward with its state in the history', async () => {
        renderRoute(REWARDS_EXAMPLE)
        fireEvent.click(await screen.findByTestId('rewards-history'))
        const sheet = await screen.findByTestId('rewards-history-sheet')
        expect(within(sheet).getAllByText('Invite: mia')).toHaveLength(3)
        expect(within(sheet).getByText('Bug report')).toBeInTheDocument()
        expect(within(sheet).getAllByText('On the way')).toHaveLength(2)
        expect(within(sheet).getByText('Available until Mar 5')).toBeInTheDocument()
        expect(within(sheet).getAllByText('Spent')).toHaveLength(4)
    })

    it('shows no dollars on iOS', async () => {
        mockIOS = true
        renderRoute(REWARDS_EXAMPLE)
        await screen.findByTestId('rewards-balance')
        expect(screen.getByText('Network')).toBeInTheDocument()
        expect(screen.getByText('Invite until Jan 7.')).toBeInTheDocument()
        expect(
            within(screen.getByTestId('rewards-friend-sam')).getByText('Active · Next: $250 spent')
        ).toBeInTheDocument()
        // a friend's spend threshold stays: it is their own activity, not money paid for the invite
        expect(document.body.textContent).not.toMatch(/\+\$|earned|\$30|\$23\.18|\$20/)
        expect(screen.queryByTestId('rewards-history')).not.toBeInTheDocument()
    })
})

describe('rewards-v3-new-inviter', () => {
    it('shows $0, no second line, the invite button and an empty friend list', async () => {
        renderRoute(REWARDS_NEW_INVITER)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$0')).toBeInTheDocument()
        expect(within(balance).queryByText(/on the way|under review|expires/)).not.toBeInTheDocument()
        expect(within(balance).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
        expect(screen.getByText('No invites yet')).toBeInTheDocument()
        expect(screen.queryByText(/Earned from invites before/)).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-history')).not.toBeInTheDocument()
    })
})

describe('rewards-v3-in-review', () => {
    it('shows the Reward in review on the balance line and on the friend row', async () => {
        renderRoute(REWARDS_ONE_IN_REVIEW)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$0')).toBeInTheDocument()
        expect(within(balance).getByText('$20 under review.')).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-mia')).getByText('Under review')).toBeInTheDocument()
    })
})

describe('load failure', () => {
    it('says the Rewards did not load and offers to try again', async () => {
        mockGetRewards.mockRejectedValue(new Error('501'))
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        renderWithIntl(
            <QueryClientProvider client={client}>
                <RewardsRoute />
            </QueryClientProvider>
        )
        expect(await screen.findByText('Rewards did not load.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
})
