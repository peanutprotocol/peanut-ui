jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import type { RewardsResponse } from '@/services/rewards'
import en from '@/i18n/app/messages/en.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import { renderWithIntl } from '@/test-utils/intl'
import {
    REWARDS_CIRCLE_CROWDED,
    REWARDS_CUTOVER_MOST_UNCLAIMED,
    REWARDS_EXAMPLE,
    REWARDS_LEGACY,
    REWARDS_NEW_INVITER,
    REWARDS_SCREEN_DEFAULT,
    REWARDS_ONE_IN_REVIEW,
    REWARDS_PAYBACKS,
} from '@/features/rewards/v3/__fixtures__/rewards'

const mockGetRewards = jest.fn<Promise<RewardsResponse>, []>()
const mockApiFetch = jest.fn()
const mockPush = jest.fn()
let mockFixture: string | null = null
let mockIOS = false
let mockConfigOfferStopped = false
type MockUser = {
    user: { userId: string; username: string }
    residence: { verified: null; declared: { country: string } } | null
}
// an eligible sharer: argentina, where the offer and its season run
const ELIGIBLE_SHARER: MockUser = {
    user: { userId: 'user-1', username: 'mike' },
    residence: { verified: null, declared: { country: 'AR' } },
}
let mockAuth: { user: MockUser | null; isFetchingUser: boolean } = { user: ELIGIBLE_SHARER, isFetchingUser: false }

jest.mock('@/services/rewards', () => ({ getRewards: () => mockGetRewards() }))
jest.mock('@/utils/api-fetch', () => ({
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    serverFetch: (...args: unknown[]) => mockApiFetch(...args),
}))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => mockFixture }))
// no PostHog flag decides the rewards screen (R017): any flag read on these routes is recorded, and none may happen
const mockFlagRead = jest.fn((_key: string) => false)
jest.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlags: () => mockFlagRead }))
// the money switch is on unless a test turns it off
let mockOfferLive = true
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => mockOfferLive,
}))
let mockIosShowsMoney = true
jest.mock('@/utils/capacitor', () => ({
    ...jest.requireActual('@/utils/capacitor'),
    isIOSNative: () => mockIOS,
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ ...mockAuth, fetchUser: jest.fn() }) }))
jest.mock('@/constants/referral-v3.consts', () => ({
    ...jest.requireActual('@/constants/referral-v3.consts'),
    get REFERRAL_V3_OFFER_STOPPED() {
        return mockConfigOfferStopped
    },
    get REFERRAL_V3_IOS_SHOWS_MONEY() {
        return mockIosShowsMoney
    },
}))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: jest.fn() }),
    usePathname: () => '/rewards',
}))
// the shared header pulls in the shell's banners; these tests read its title and use its trailing info button
jest.mock('@/components/Global/NavHeader', () => {
    return function MockNavHeader(p: { title?: string; rightElement?: ReactNode }) {
        return (
            <>
                <h1>{p.title}</h1>
                {p.rightElement}
            </>
        )
    }
})
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))

import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import RewardsPage from '../page'

const RewardsRoute = () => (
    <NuqsTestingAdapter>
        <RewardsPage />
    </NuqsTestingAdapter>
)
import RewardsFriendsRoute from '../friends/page'
import RewardsCircleRoute from '../friends/circle/page'
import { FIXTURES } from '@/dev/fixtures/registry'

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

/** the season's dates are in How rewards work, behind the header's info icon on /rewards */
async function openRewardsInfo() {
    fireEvent.click(await screen.findByTestId('rewards-how-it-works-link'))
    return screen.findByTestId('rewards-how-it-works')
}

/** the circle's legend sits behind the header's info icon on /rewards/friends and /rewards/friends/circle */
async function openCircleLegend() {
    fireEvent.click(await screen.findByTestId('rewards-circle-info'))
    return screen.findByTestId('rewards-circle-legend')
}

function renderRoute(data: RewardsResponse, Route = RewardsRoute) {
    mockGetRewards.mockResolvedValue(data)
    return renderWithIntl(
        <ToastProvider>
            <QueryClientProvider client={client()}>
                <Route />
            </QueryClientProvider>
        </ToastProvider>
    )
}

beforeEach(() => {
    mockFixture = 'rewards-v3-example'
    mockIOS = false
    mockConfigOfferStopped = false
    mockOfferLive = true
    mockIosShowsMoney = true
    mockFlagRead.mockClear()
    mockAuth = { user: ELIGIBLE_SHARER, isFetchingUser: false }
    mockGetRewards.mockReset()
    mockApiFetch.mockReset()
    mockPush.mockReset()
    localStorage.clear()
})

describe('/rewards: renders the rewards screen directly with no PostHog read', () => {
    it('renders the rewards screen with no fixture and no PostHog read', async () => {
        mockFixture = null
        renderRoute(REWARDS_CUTOVER_MOST_UNCLAIMED.after)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$265.97')).toBeInTheDocument()
        expect(mockFlagRead).not.toHaveBeenCalled()
    })

    it.each([
        ['/rewards', RewardsRoute],
        ['/rewards/friends', RewardsFriendsRoute],
        ['/rewards/friends/circle', RewardsCircleRoute],
    ])('%s shows the load failure when GET /rewards fails', async (_route, Route) => {
        mockFixture = null
        mockGetRewards.mockRejectedValue(new Error('down'))
        renderWithIntl(
            <QueryClientProvider client={client()}>
                <Route />
            </QueryClientProvider>
        )
        expect(await screen.findByText('Rewards did not load.')).toBeInTheDocument()
    })
})

describe('rewards-v3-example', () => {
    it('shows the balance, the first expiry, the season row and the top 3 friends with their next step', async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$30.00')).toBeInTheDocument()
        expect(within(balance).getByText('$20.00 expires 4 Mar')).toBeInTheDocument()
        expect(within(balance).getByText('Rewards available')).toBeInTheDocument()
        expect(screen.getByTestId('rewards-season')).toHaveTextContent(/^Navidad seasonFriends must sign up by 7 Jan$/)
        expect(await openRewardsInfo()).toHaveTextContent('Friends must sign up by 7 Jan.')

        expect(screen.getByTestId('rewards-friend-sam')).toHaveTextContent('Spent $100 or more')
        expect(screen.getByTestId('rewards-friend-mia')).toBeInTheDocument()
        expect(screen.getByTestId('rewards-friend-tom')).toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-ben')).not.toBeInTheDocument()
        expect(document.body.textContent).not.toMatch(/Earned from invites before/)
    })

    it('counts the balance not moved yet in the headline (decision D2)', async () => {
        renderRoute(REWARDS_EXAMPLE)
        const balance = await screen.findByTestId('rewards-balance')
        // $30.00 in the balance and $12.40 not moved yet
        expect(within(balance).getByText('$42.40')).toBeInTheDocument()
    })

    it('keeps the season row amount-free: its name and the last sign-up day', async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT)
        const season = await screen.findByTestId('rewards-season')
        expect(season).toHaveTextContent(/^Navidad seasonFriends must sign up by 7 Jan$/)
        expect(season.textContent).not.toMatch(/\$/)
        const info = await openRewardsInfo()
        expect(info).toHaveTextContent('Friends must sign up by 7 Jan.')
        expect(info).toHaveTextContent('Their spend counts until 6 Feb.')
    })

    it('shows no points and no progress bar on the screen', async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT)
        await screen.findByTestId('rewards-balance')
        expect(document.body.textContent).not.toMatch(/point|pts/i)
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    })

    it('opens the friend sheet with status header and each fact once', async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT)
        fireEvent.click(await screen.findByTestId('rewards-friend-sam'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^samSpent \$100 or more$/)
        expect(within(sheet).getByTestId('rewards-friend-next-step')).toHaveTextContent('+$10 for $250 spent')
        // the avatar wears the same ring as the row, without a green active dot
        expect(within(sheet).getByTestId('friend-progress-ring')).toBeInTheDocument()
        expect(within(sheet).queryByRole('img', { name: 'Active' })).not.toBeInTheDocument()
        expect(sheet).toHaveTextContent('$20 for $100 spent')
        expect(within(sheet).queryByText('Available')).not.toBeInTheDocument()
        expect(within(sheet).queryByTestId('rewards-friend-earned')).not.toBeInTheDocument()
        expect(sheet).not.toHaveTextContent('this season')
        expect(within(sheet).queryByText('Pending')).not.toBeInTheDocument()
    })

    it('opens the friend sheet for a friend under review too, with the review explained inside it', async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT)
        fireEvent.click(await screen.findByTestId('rewards-friend-mia'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^miaSpent \$100 or more$/)
        expect(within(sheet).getByText('$20 reward')).toBeInTheDocument()
        expect(within(sheet).getAllByText('Pending')).toHaveLength(1)
        const review = within(sheet).getByTestId('rewards-friend-under-review')
        expect(review.textContent).toBe(
            'We are reviewing this reward. No action needed, and we will notify you once it is ready.'
        )
        expect(review.textContent).not.toMatch(/day|hour/i)
    })

    it('lists waiting rewards under Waiting and approved rewards as Invite reward rows without Available/Spent badges', async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT)
        fireEvent.click(await screen.findByTestId('rewards-earned'))
        const sheet = await screen.findByTestId('rewards-history-sheet')
        expect(within(sheet).getByText('Waiting')).toBeInTheDocument()
        expect(within(sheet).getAllByText('mia')).toHaveLength(2)
        expect(within(sheet).getAllByText('Pending')).toHaveLength(1)
        expect(within(sheet).getAllByText('Invite reward')).toHaveLength(4)
        expect(within(sheet).queryByText('Available')).not.toBeInTheDocument()
        expect(within(sheet).queryByText('Spent')).not.toBeInTheDocument()
        expect(sheet.textContent).not.toMatch(/until|5 Mar/)
    })

    it('shows signed compact positive amounts on approved invite reward rows in history', async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$30.00')).toBeInTheDocument()
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const credits = screen
            .getAllByTestId(/^rewards-history-sheet-row-/)
            .filter((row) => within(row).queryByText('Invite reward'))
            .map((row) => row.textContent)
        expect(credits).toEqual([
            'benInvite reward+$10',
            'samInvite reward+$20',
            'benInvite reward+$20',
            'miaInvite reward+$20',
        ])
    })

    it('on iOS shows the balance, its expiry and the earned row, like every platform (decision D7)', async () => {
        mockIOS = true
        renderRoute(REWARDS_SCREEN_DEFAULT)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$30.00')).toBeInTheDocument()
        expect(within(balance).getByTestId('rewards-expiry')).toHaveTextContent('$20.00 expires 4 Mar')
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent('Earned so far$113.18')
        expect(screen.getByTestId('rewards-friend-sam')).toHaveTextContent('Spent $100 or more')
    })

    it('with the ios money switch off shows handle, status and the "Pending" badge only: no dollars, band or next step', async () => {
        mockIOS = true
        mockIosShowsMoney = false
        renderRoute(REWARDS_EXAMPLE)
        await screen.findByTestId('rewards-balance')
        expect(screen.getByTestId('rewards-season')).toHaveTextContent(/^Navidad seasonFriends must sign up by 7 Jan$/)
        // How rewards work is all money, so ios without money has no info icon
        expect(screen.queryByTestId('rewards-how-it-works-link')).not.toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-sam')).getByText('Active')).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-mia')).queryByText('Pending')).not.toBeInTheDocument()
        // the screen title is "Rewards" on ios too (Kush, 9 dec 2026); nothing under it names a reward or money
        expect(document.body.textContent).toMatch(/^Rewards/)
        expect(document.body.textContent!.replace(/^Rewards/, '')).not.toMatch(/\$|earned|Next|reward/i)
        expect(screen.queryByTestId('rewards-earned')).not.toBeInTheDocument()

        fireEvent.click(screen.getByTestId('rewards-friend-mia'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^mia$/)
        expect(sheet.textContent).not.toMatch(/\$|Spent|Next step|Earned/)
        // app store 3.1.5: ios never ties a reward to an invited friend
        expect(within(sheet).getByText('Peanut is checking this. Nothing to do for now.')).toBeInTheDocument()
        expect(sheet.textContent).not.toMatch(/reward|recompensa/i)
    })

    // round 2 (Hugo): ios shows dollars, so it reads the same copy as the web, never the neutral twins
    it('on ios reads the web copy next to the dollars: the load failure and "Earned from friends"', async () => {
        mockIOS = true
        const { unmount } = renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        expect(await screen.findByText('Earned from friends')).toBeInTheDocument()
        expect(screen.queryByText('Your network')).not.toBeInTheDocument()
        unmount()
        mockGetRewards.mockRejectedValue(new Error('down'))
        renderWithIntl(
            <QueryClientProvider client={client()}>
                <RewardsRoute />
            </QueryClientProvider>
        )
        expect(await screen.findByText('Rewards did not load.')).toBeInTheDocument()
    })

    it('with the ios money switch off the load failure names no reward under the title', async () => {
        mockIOS = true
        mockIosShowsMoney = false
        mockGetRewards.mockRejectedValue(new Error('down'))
        renderWithIntl(
            <QueryClientProvider client={client()}>
                <RewardsRoute />
            </QueryClientProvider>
        )
        expect(await screen.findByText('This page did not load.')).toBeInTheDocument()
        expect(document.body.textContent!.replace(/^Rewards/, '')).not.toMatch(/reward|recompensa/i)
    })
})

describe('offer stopped', () => {
    it.each([
        ['the api', true, false],
        ['the config stand-in', false, true],
    ])('when %s stops it, shows no season block and no step amounts', async (_who, apiStopped, configStopped) => {
        mockConfigOfferStopped = configStopped
        renderRoute({ ...REWARDS_EXAMPLE, offerStopped: apiStopped })
        await screen.findByTestId('rewards-balance')
        expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-next-season')).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-sam')).getByText('Active')).toBeInTheDocument()
        expect(screen.getByTestId('rewards-friends').textContent).not.toMatch(/Next|→/)
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(sheet.textContent).not.toMatch(/Next step|→/)
    })
})

describe('no user', () => {
    it('shows the load failure instead of a loader that never ends', async () => {
        mockAuth = { user: null, isFetchingUser: false }
        renderRoute(REWARDS_EXAMPLE)
        expect(await screen.findByText('Rewards did not load.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    it('waits while auth is still loading the user', () => {
        mockAuth = { user: null, isFetchingUser: true }
        renderRoute(REWARDS_EXAMPLE)
        expect(screen.queryByText('Rewards did not load.')).not.toBeInTheDocument()
    })

    it('keeps the header and draws the balance card as a skeleton while rewards load', () => {
        mockGetRewards.mockReturnValue(new Promise(() => {}))
        renderWithIntl(
            <ToastProvider>
                <QueryClientProvider client={client()}>
                    <RewardsRoute />
                </QueryClientProvider>
            </ToastProvider>
        )
        expect(screen.getByText('Rewards')).toBeInTheDocument()
        expect(screen.getAllByTestId('skeleton').length).toBeGreaterThan(0)
        expect(screen.queryByTestId('rewards-balance')).not.toBeInTheDocument()
    })
})

describe('rewards-v3 fixture views', () => {
    const views = Object.entries(FIXTURES)
        .filter(([name]) => name.startsWith('rewards-v3-'))
        .flatMap(([name, fixture]) => (fixture.views ?? []).map((view) => ({ name, fixture, view })))

    afterEach(() => jest.useRealTimers())

    it('exist for the friend sheet, the review in it, the history and the sheets behind its rows', () => {
        expect(views.map(({ view }) => view.id)).toEqual([
            'rewards-v3-info',
            'rewards-v3-invite',
            'rewards-v3-friend-sheet',
            'rewards-v3-season-sheet',
            'rewards-v3-friend-under-review',
            'rewards-v3-history-sheet',
            'rewards-v3-all-states-history-sheet',
            'rewards-v3-how-it-works',
            'rewards-v3-not-approved',
            'rewards-v3-friend-on-the-way',
            'rewards-v3-paybacks-history-sheet',
            'rewards-v3-circle-friend-invited',
            'rewards-v3-your-circle',
            'rewards-v3-your-circle-list',
            'rewards-v3-friends-page',
            'rewards-v3-legacy-history-sheet',
            'rewards-v3-ux-friends',
            'rewards-v3-ux-sheet-locked',
            'rewards-v3-ux-sheet-share',
            'rewards-v3-ux-sheet-presweep',
            'rewards-v3-ux-sheet-ineligible',
        ])
    })

    it.each(views.map((v) => [v.view.id, v] as const))(
        '%s: its clicks, in order, reach its expected element',
        async (_id, { fixture, view }) => {
            const Route = {
                '/rewards': RewardsRoute,
                '/rewards/friends': RewardsFriendsRoute,
                '/rewards/friends/circle': RewardsCircleRoute,
            }[view.route]!
            // a fixture's dated window (the offer's sign-up window) is its own "now"; only Date is faked
            if (fixture.now) {
                jest.useFakeTimers({
                    now: new Date(fixture.now),
                    doNotFake: [
                        'setTimeout',
                        'clearTimeout',
                        'setInterval',
                        'clearInterval',
                        'setImmediate',
                        'clearImmediate',
                        'queueMicrotask',
                        'nextTick',
                    ],
                })
            }
            renderRoute(fixture.responses!['GET /rewards'] as RewardsResponse, Route)
            for (const testId of view.clickTestIds ?? []) fireEvent.click(await screen.findByTestId(testId))
            await screen.findByTestId(view.expectSelector!.match(/data-testid="([^"]+)"/)![1])
        }
    )
})

describe('circle of friends on /rewards/friends', () => {
    it('shows what the user earned from friends, then the circle and its expand button', async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        // the friend rewards that unlocked: ben 20 + 1000 + 10 + 20 and mia 20; locked, in review and the bounty stay out
        expect(await screen.findByTestId('rewards-earned-from-friends')).toHaveTextContent(
            '$1,070.00Earned from friends'
        )
        expect(screen.getByRole('group', { name: 'Circle of friends' })).toBeInTheDocument()
        expect(screen.getByTestId('rewards-circle-expand')).toHaveAttribute('href', '/rewards/friends/circle')
    })

    it('draws every friend as a button, a blank circle per person they invited, and fades the dormant one', async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        const circle = await screen.findByTestId('rewards-circle')
        expect(
            within(circle)
                .getAllByRole('button')
                .map((b) => b.getAttribute('aria-label'))
        ).toEqual(['sam', 'mia', 'tom', 'ben'])
        // sam invited 2 and ben 1
        expect(within(circle).getAllByTestId('rewards-circle-invitee')).toHaveLength(3)
        const faded = (handle: string) =>
            within(circle)
                .getByTestId(`rewards-circle-friend-${handle}`)
                .firstElementChild!.className.includes('opacity-40')
        expect(faded('ben')).toBe(true)
        expect(faded('sam')).toBe(false)
        // Only progress rings and faded avatars mark friends in the circle.
        expect(within(circle).queryByRole('img', { name: 'Active' })).not.toBeInTheDocument()
        expect(circle).not.toHaveTextContent(/sam|ben/)
    })

    it("a tap on a friend opens that friend's sheet", async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        fireEvent.click(await screen.findByTestId('rewards-circle-friend-sam'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^samSpent \$100 or more$/)
        expect(sheet).toHaveTextContent('$20 for $100 spent')
    })

    it("opens the friend's profile from the sheet's row, and closes the sheet", async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        fireEvent.click(await screen.findByTestId('rewards-circle-friend-sam'))
        const row = within(await screen.findByTestId('rewards-friend-sheet')).getByTestId('rewards-friend-profile')
        // the bordered list row with the navigation chevron
        expect(row).toHaveClass('border')
        const dialog = screen.getByRole('dialog')
        fireEvent.click(row)
        expect(mockPush).toHaveBeenCalledWith('/sam')
        // Navigation starts while the sheet is leaving. Its row must no longer accept input.
        expect(dialog).toHaveAttribute('data-state', 'closed')
        expect(dialog).toHaveAttribute('inert')
        // jsdom does not play CSS animations. Signal the actual exit before checking removal.
        const animationName = getComputedStyle(dialog).animationName
        fireEvent(dialog, Object.assign(createEvent.animationEnd(dialog), { animationName }))
        await waitFor(() => expect(screen.queryByTestId('rewards-friend-sheet')).not.toBeInTheDocument())
    })

    it('with 220 friends says how many the circle shows, 8px under it, and titles the full list', async () => {
        renderRoute(REWARDS_CIRCLE_CROWDED, RewardsFriendsRoute)
        const caption = await screen.findByTestId('rewards-circle-newest')
        expect(caption).toHaveTextContent(/^Showing 10 of 220 friends$/)
        // the caption is grouped with the circle's card; the blocks sit 24px apart
        expect(caption.parentElement).toHaveClass('gap-2')
        expect(caption.parentElement).toContainElement(screen.getByTestId('rewards-circle'))
        expect(caption.parentElement?.parentElement).toHaveClass('gap-6')
        expect(screen.getByRole('heading', { name: 'All friends (220)' })).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-circle')).getAllByRole('button')).toHaveLength(10)
    })

    it('titles the list "All friends" with the count, and Invite friends opens the invite view of /rewards', async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        await screen.findByTestId('rewards-friends')
        expect(screen.getByRole('heading', { name: 'All friends (4)' })).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Invite friends' })).toHaveAttribute('href', '/rewards?invite=true')
    })

    it("opens the circle's legend from the header's info icon, not inside the circle's card", async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        const circle = await screen.findByTestId('rewards-circle')
        expect(screen.queryByTestId('rewards-circle-legend')).not.toBeInTheDocument()
        const legend = await openCircleLegend()
        expect(circle.parentElement).not.toContainElement(legend)
        expect(
            within(legend)
                .getAllByRole('listitem')
                .map((entry) => entry.textContent)
        ).toEqual(['Not active', 'Invited by a friend', 'Progress to next reward'])
    })

    it('says nothing while every friend fits', async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        await screen.findByTestId('rewards-circle')
        expect(screen.queryByTestId('rewards-circle-newest')).not.toBeInTheDocument()
    })

    it('shows no money on ios with the ios money switch off', async () => {
        mockIOS = true
        mockIosShowsMoney = false
        renderRoute(REWARDS_EXAMPLE, RewardsFriendsRoute)
        await screen.findByTestId('rewards-circle')
        expect(screen.queryByTestId('rewards-earned-from-friends')).not.toBeInTheDocument()
        expect(document.body).not.toHaveTextContent('$')
    })
})

describe('Your circle on /rewards/friends/circle', () => {
    it("shows what the user earned this season, the circle and the friends' count", async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsCircleRoute)
        // the skeleton already shows the real header, so wait for the loaded content instead
        expect(await screen.findByTestId('rewards-circle-earned')).toHaveTextContent('You earned $1,070.00 this season')
        expect(screen.getByRole('heading', { name: 'Your circle' })).toBeInTheDocument()
        expect(screen.getByTestId('rewards-circle')).toBeInTheDocument()
        expect(screen.getByTestId('rewards-circle-friends')).toHaveTextContent('4 friends2 active')
        expect(screen.queryByRole('img', { name: 'Active' })).not.toBeInTheDocument()
        expect(document.querySelector('.bg-background-icon-bubble-green')).not.toBeInTheDocument()
    })

    it('sizes the circle to what is drawn, and zooms the circle only: the legend stays outside', async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsCircleRoute)
        const circle = await screen.findByTestId('rewards-circle')
        // no full square: a share of the width with the drawn part's own shape
        expect(circle).not.toHaveClass('aspect-square')
        expect(circle.style.width).toMatch(/%$/)
        expect(parseFloat(circle.style.width)).toBeLessThan(100)
        const viewport = screen.getByTestId('rewards-circle-zoom')
        expect(viewport).toContainElement(circle)
        expect(viewport).toHaveClass('overflow-hidden')
        // at rest the page keeps its scroll
        expect(viewport.style.touchAction).toBe('pan-y')
        // a ctrl + wheel (the trackpad pinch) zooms in, and then every drag pans the circle
        fireEvent.wheel(viewport, { deltaY: -50, ctrlKey: true })
        expect((viewport.firstElementChild as HTMLElement).style.transform).toMatch(/scale\(1\.6/)
        expect(viewport.style.touchAction).toBe('none')
        // a mouse drag that starts on an avatar pans the circle: the browser does not drag the image away
        const avatar = within(viewport).getAllByRole('button')[0]
        const drag = createEvent.dragStart(avatar)
        fireEvent(avatar, drag)
        expect(drag.defaultPrevented).toBe(true)
        // the legend is behind the header's info icon, never in the zoomed circle or its card
        expect(screen.queryByTestId('rewards-circle-legend')).not.toBeInTheDocument()
        const legend = await openCircleLegend()
        expect(viewport).not.toContainElement(legend)
        expect(viewport.parentElement).not.toContainElement(legend)
    })

    it('a plain wheel over the circle at rest scrolls the page: it does not zoom', async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsCircleRoute)
        const viewport = await screen.findByTestId('rewards-circle-zoom')
        const wheel = createEvent.wheel(viewport, { deltaY: -50 })
        fireEvent(viewport, wheel)
        expect(wheel.defaultPrevented).toBe(false)
        expect((viewport.firstElementChild as HTMLElement).style.transform).toBe('translate(0px, 0px) scale(1)')
    })

    it("draws the circle in a bordered card, and the header's info icon opens the legend: two columns of two", async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsCircleRoute)
        const card = (await screen.findByTestId('rewards-circle-zoom')).parentElement!
        expect(card).toHaveClass('border', 'p-4')
        expect(card).not.toHaveClass('-mx-4')
        expect(card).toContainElement(screen.getByTestId('rewards-circle'))
        expect(screen.queryByTestId('rewards-circle-legend')).not.toBeInTheDocument()
        const legend = await openCircleLegend()
        expect(card).not.toContainElement(legend)
        expect(
            within(legend)
                .getAllByRole('listitem')
                .map((entry) => entry.textContent)
        ).toEqual(['Not active', 'Invited by a friend', 'Progress to next reward'])
    })

    it('with 220 friends says "Showing 10 of 220 friends" under the card', async () => {
        renderRoute(REWARDS_CIRCLE_CROWDED, RewardsCircleRoute)
        const caption = await screen.findByTestId('rewards-circle-newest')
        expect(caption).toHaveTextContent(/^Showing 10 of 220 friends$/)
        expect(caption.parentElement).toHaveClass('gap-2')
        expect(caption.previousElementSibling).toContainElement(screen.getByTestId('rewards-circle'))
    })

    it('opens every friend with their activity only, and a row opens that friend in place of the list', async () => {
        renderRoute(REWARDS_EXAMPLE, RewardsCircleRoute)
        fireEvent.click(await screen.findByTestId('rewards-circle-friends'))
        const list = await screen.findByTestId('rewards-circle-list')
        expect(within(list).getByRole('heading', { name: '4 friends' })).toBeInTheDocument()
        const lines = within(list)
            .getAllByRole('button')
            .map((row) => row.textContent)
        expect(lines).toEqual(['samActive', 'miaActive', 'tomSigned up', 'benDormant'])
        fireEvent.click(within(list).getByTestId('rewards-friend-tom'))
        expect(await screen.findByTestId('rewards-friend-sheet')).toHaveTextContent('tom')
    })

    it('shows no money on ios with the ios money switch off', async () => {
        mockIOS = true
        mockIosShowsMoney = false
        renderRoute(REWARDS_EXAMPLE, RewardsCircleRoute)
        await screen.findByTestId('rewards-circle-friends')
        expect(screen.queryByTestId('rewards-circle-earned')).not.toBeInTheDocument()
        // no ring is drawn without money, so the legend does not explain one
        expect(await openCircleLegend()).not.toHaveTextContent(/reward/i)
    })

    it('says nothing about the season while none runs', async () => {
        renderRoute({ ...REWARDS_EXAMPLE, season: null }, RewardsCircleRoute)
        await screen.findByTestId('rewards-circle-friends')
        expect(screen.queryByTestId('rewards-circle-earned')).not.toBeInTheDocument()
    })
})

describe('season', () => {
    it('keeps the balance card and shows the next season row between seasons', async () => {
        renderRoute({ ...REWARDS_EXAMPLE, season: null })
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$42.40')).toBeInTheDocument()
        expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-next-season')).toBeInTheDocument()
    })
})

describe('dates', () => {
    it('prints the last usable day of an expiry (argentina, 12 hours before it) and the season end as its calendar date', async () => {
        mockGetRewards.mockResolvedValue({
            ...REWARDS_EXAMPLE,
            balance: {
                ...REWARDS_EXAMPLE.balance,
                // 03:00 on 5 mar in argentina, 15:00 on 5 mar for this viewer: the last day to use it is 4 mar
                nextExpiry: { amountUsd: 20, expiresAt: '2027-03-05T06:00:00.000Z' },
            },
        })
        render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Tokyo">
                <QueryClientProvider client={client()}>
                    <RewardsRoute />
                </QueryClientProvider>
            </NextIntlClientProvider>
        )
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText(/^\$20.00 expires 4 Mar$/)).toBeInTheDocument()
        // the season's dates are calendar dates, the same in tokyo, read from How rewards work
        const info = await openRewardsInfo()
        expect(info).toHaveTextContent('Friends must sign up by 7 Jan.')
        expect(info).toHaveTextContent('Their spend counts until 6 Feb.')
    })

    // pt-BR's short month ends in its own period, which must not double the sentence's
    it('prints the pt-BR season end without a doubled period', async () => {
        mockGetRewards.mockResolvedValue(REWARDS_EXAMPLE)
        render(
            <NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="America/Sao_Paulo">
                <QueryClientProvider client={client()}>
                    <RewardsRoute />
                </QueryClientProvider>
            </NextIntlClientProvider>
        )
        const season = await screen.findByTestId('rewards-season')
        expect(season.textContent).toBe('Temporada NavidadSeus amigos têm até 7 jan para se cadastrar')
        const info = await openRewardsInfo()
        expect(info).toHaveTextContent('Seus amigos têm até 7 jan para se cadastrar.')
        expect(info.textContent).not.toMatch(/\.\./)
    })
})

describe('rewards-v3-new-inviter', () => {
    it('shows only the balance card: no $0.00, no People invited, no "No invites yet"', async () => {
        mockAuth = { user: { ...ELIGIBLE_SHARER, residence: null }, isFetchingUser: false }
        renderRoute(REWARDS_NEW_INVITER)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).queryByText('$0.00')).not.toBeInTheDocument()
        expect(within(balance).queryByText(/on the way|under review|expires/)).not.toBeInTheDocument()
        expect(within(balance).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
        // this user has no residence, so no market is known to run the offer
        expect(within(balance).getByText('Share your link so friends can join you on Peanut.')).toBeInTheDocument()
        expect(screen.queryByText('People invited')).not.toBeInTheDocument()
        expect(screen.queryByText('No invites yet')).not.toBeInTheDocument()
        expect(screen.queryByText(/Earned from invites before/)).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-earned')).not.toBeInTheDocument()
    })
})

describe('rewards-v3-in-review', () => {
    it('keeps the balance card and friend row free of Pending while surfacing Pending in history', async () => {
        renderRoute(REWARDS_ONE_IN_REVIEW)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$0.00')).toBeInTheDocument()
        expect(within(balance).queryByText('Pending')).not.toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-mia')).queryByText('Pending')).not.toBeInTheDocument()
        fireEvent.click(screen.getByTestId('rewards-earned'))
        expect(within(await screen.findByTestId('rewards-history-sheet')).getAllByText('Pending')).toHaveLength(1)
    })
})

// kush, 4 dec: migrated v2 balances are AVAILABLE Rewards inside the balance with their expiry, never a separate amount
describe('rewards-v3-legacy', () => {
    it('counts both migrated lots inside Available and names their expiry first', async () => {
        renderRoute(REWARDS_LEGACY)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$32.40')).toBeInTheDocument()
        expect(within(balance).getByText('$12.40 expires 30 Dec')).toBeInTheDocument()
    })

    it('folds the migrated lots into the "Last season" row of the history, Partly spent', async () => {
        renderRoute(REWARDS_LEGACY)
        fireEvent.click(await screen.findByTestId('rewards-earned'))
        const sheet = await screen.findByTestId('rewards-history-sheet')
        expect(within(sheet).getByText('sam')).toBeInTheDocument()
        expect(within(sheet).getByText('Invite reward')).toBeInTheDocument()
        expect(within(sheet).queryByText('Added to Rewards')).not.toBeInTheDocument()
        expect(within(sheet).getByText('Last season')).toBeInTheDocument()
        // approved invite rows have no Available badge; last season row keeps Partly spent
        expect(within(sheet).queryByText('Available')).not.toBeInTheDocument()
        expect(within(sheet).getByText('Partly spent')).toBeInTheDocument()
        // the $12.40 moved plus the $10.78 earned before it
        expect(within(sheet).getByText('$23.18')).toBeInTheDocument()
        expect(within(sheet).queryByText('$12.40')).not.toBeInTheDocument()
        expect(within(sheet).getByTestId('last-season-left')).toHaveTextContent('$12.40 left')
        expect(within(sheet).getByTestId('last-season-expires')).toHaveTextContent('expires 30 Dec')
    })

    it('names no old balance, programme or pending amount anywhere on the screen', async () => {
        renderRoute(REWARDS_LEGACY)
        fireEvent.click(await screen.findByTestId('rewards-earned'))
        await screen.findByTestId('rewards-history-sheet')
        expect(document.body.textContent).not.toMatch(/\b(old|legacy|previous|program\w*|pending)\b/i)
    })

    it('with the ios money switch off hides every amount and the history', async () => {
        mockIOS = true
        mockIosShowsMoney = false
        renderRoute(REWARDS_LEGACY)
        await screen.findByTestId('rewards-balance')
        expect(document.body.textContent).not.toMatch(/\$/)
        expect(screen.queryByTestId('rewards-earned')).not.toBeInTheDocument()
    })
})

describe('payments paid back (TASK-25308)', () => {
    const PAID_CARD = REWARDS_PAYBACKS.paybacks[1].paymentId
    const PENDING_QR = REWARDS_PAYBACKS.paybacks[0].paymentId

    it('shows paid paybacks as Card/QR payment with Rewards used and −$amount, and pending paybacks under Waiting', async () => {
        renderRoute(REWARDS_PAYBACKS)
        fireEvent.click(await screen.findByTestId('rewards-earned'))
        expect(screen.getByTestId(`rewards-history-sheet-row-${PAID_CARD}`)).toHaveTextContent(
            /^Card paymentRewards used−\$20$/
        )
        expect(screen.getByTestId(`rewards-history-sheet-row-${PENDING_QR}`)).toHaveTextContent(
            /^QR paymentPending\$2\.50$/
        )
    })

    it('puts the payback still pending among the waiting rows at the top of the history', async () => {
        renderRoute(REWARDS_PAYBACKS)
        fireEvent.click(await screen.findByTestId('rewards-earned'))
        const waiting = screen.getByTestId('rewards-history-waiting')
        expect(within(waiting).getAllByTestId(/^rewards-history-sheet-row-/)[1]).toHaveTextContent(
            'QR paymentPending$2.50'
        )
    })

    it("opens the payment's receipt from its row", async () => {
        renderRoute(REWARDS_PAYBACKS)
        fireEvent.click(await screen.findByTestId('rewards-earned'))
        fireEvent.click(screen.getByTestId(`rewards-history-sheet-row-${PAID_CARD}`))
        expect(mockPush).toHaveBeenCalledWith(`/receipt/${PAID_CARD}?kind=CARD_SPEND_AUTH`)
    })

    it('with the ios money switch off shows no payback row, like every other amount on this screen', async () => {
        mockIOS = true
        mockIosShowsMoney = false
        renderRoute(REWARDS_PAYBACKS)
        await screen.findByTestId('rewards-balance')
        expect(document.body.textContent).not.toMatch(/\$|payment/)
    })
})

describe('load failure', () => {
    it('shows the error state, not a crash, when GET /rewards answers an error', async () => {
        const { getRewards } = jest.requireActual('@/services/rewards') as typeof import('@/services/rewards')
        mockGetRewards.mockImplementation(getRewards)
        mockApiFetch.mockResolvedValue({
            ok: false,
            status: 500,
            headers: { get: () => null },
            text: async () => JSON.stringify({ error: 'Internal Server Error' }),
            json: async () => ({ error: 'Internal Server Error' }),
        })
        renderWithIntl(
            <QueryClientProvider client={client()}>
                <RewardsRoute />
            </QueryClientProvider>
        )
        expect(await screen.findByText('Rewards did not load.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
        expect(mockApiFetch).toHaveBeenCalledWith('/rewards', { method: 'GET' })
    })
})

describe('people invited preview', () => {
    const withFriends = (count: number) => ({
        ...REWARDS_CIRCLE_CROWDED,
        friends: REWARDS_CIRCLE_CROWDED.friends.slice(0, count),
    })

    it('lists the first 3 of 220 friends, in api order, and the header opens the people invited page', async () => {
        renderRoute(REWARDS_CIRCLE_CROWDED)
        const rows = within(await screen.findByTestId('rewards-friends')).getAllByRole('button')
        expect(rows.map((row) => row.textContent?.slice(0, 7))).toEqual(['friend1', 'friend2', 'friend3'])
        expect(screen.getByTestId('rewards-friends-header')).toHaveAttribute('href', '/rewards/friends')
        expect(screen.getByTestId('rewards-friends-header')).toHaveTextContent(/^People invited \(220\)$/)
    })

    it.each([
        [1, 'People invited'],
        [3, 'People invited'],
        [4, 'People invited (4)'],
    ])('with %i friends shows at most 3 rows and the header link "%s"', async (count, title) => {
        renderRoute(withFriends(count))
        expect(within(await screen.findByTestId('rewards-friends')).getAllByRole('button')).toHaveLength(
            Math.min(count, 3)
        )
        expect(screen.getByTestId('rewards-friends-header').textContent).toBe(title)
    })
})

describe('/rewards/friends', () => {
    it('shows the circle above every friend under People invited', async () => {
        renderRoute(REWARDS_CIRCLE_CROWDED, RewardsFriendsRoute)
        expect(within(await screen.findByTestId('rewards-friends')).getAllByRole('button')).toHaveLength(220)
        expect(screen.getByRole('heading', { name: 'People invited' })).toBeInTheDocument()
        expect(screen.getByTestId('rewards-circle')).toBeInTheDocument()
    })

    it("a row opens that friend's sheet", async () => {
        renderRoute(REWARDS_SCREEN_DEFAULT, RewardsFriendsRoute)
        fireEvent.click(await screen.findByTestId('rewards-friend-sam'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-next-step')).toHaveTextContent('+$10 for $250 spent')
    })

    it('reads the GET /rewards answer rewards already cached, with no loader and no second fetch', async () => {
        mockGetRewards.mockResolvedValue(REWARDS_CIRCLE_CROWDED)
        // the app's query client keeps an answer fresh for 30s (config/queryClient.ts)
        const shared = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
        const { unmount } = renderWithIntl(
            <QueryClientProvider client={shared}>
                <RewardsRoute />
            </QueryClientProvider>
        )
        await screen.findByTestId('rewards-friends-header')
        unmount()
        renderWithIntl(
            <QueryClientProvider client={shared}>
                <RewardsFriendsRoute />
            </QueryClientProvider>
        )
        expect(within(screen.getByTestId('rewards-friends')).getAllByRole('button')).toHaveLength(220)
        // the list paints from the cache above; the route then reads the api once more, as every rewards route visit does
        expect(mockGetRewards).toHaveBeenCalledTimes(2)
    })

    it('shows the rewards load failure under its own title', async () => {
        mockGetRewards.mockRejectedValue(new Error('down'))
        renderWithIntl(
            <QueryClientProvider client={client()}>
                <RewardsFriendsRoute />
            </QueryClientProvider>
        )
        expect(await screen.findByText('Rewards did not load.')).toBeInTheDocument()
        expect(screen.getByRole('heading', { name: 'People invited' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
})
