/**
 * the referral v3 rewards screen after Konrad's review (TASK-25297) and the rewards clarity pass (TASK-26117):
 * the balance card (balance, the first expiry, invite), How rewards work behind the header's info icon, the
 * season row and its sheet, the people invited with each one's next step, and the sheets behind a waiting, a
 * refused and a held reward. a new user where the offer runs, and Invite friends on the balance card, get the offer.
 */
import type { ReactNode } from 'react'
import { NuqsTestingAdapter } from 'nuqs/adapters/testing'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToastProvider } from '@/components/0_Bruddle/Toast'
import { REFERRAL_V3_REWARD_LIFE_MONTHS, REFERRAL_V3_UNLOCK_WAIT_DAYS } from '@/constants/referral-v3.consts'
import { renderWithIntl } from '@/test-utils/intl'
import type { RewardsResponse } from '@/services/rewards'
import { friendOfferVersion, snoozeFriendOffer } from '@/features/attention/surfaces/zone/friendOfferSnooze'
import {
    REWARDS_ALL_STATES,
    REWARDS_FORFEITED_PART_SPENT,
    REWARDS_CUTOVER_AIRDROP_ONLY,
    REWARDS_CUTOVER_MOST_CLAIMED,
    REWARDS_CUTOVER_MOST_UNCLAIMED,
    REWARDS_EXAMPLE,
    REWARDS_LEGACY,
    REWARDS_NEW_INVITER,
    REWARDS_SCREEN_DEFAULT,
} from '../__fixtures__/rewards'

let mockRewards: RewardsResponse
let mockRewardsPending = false
jest.mock('@/services/rewards', () => ({
    getRewards: () => (mockRewardsPending ? new Promise(() => {}) : Promise.resolve(mockRewards)),
}))

let mockCountry = 'AR'
let mockInvitedBy: string | null = null
let mockIOS = false
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: {
            user: { userId: 'user-a', username: 'alice' },
            residence: { declared: { country: mockCountry } },
            invitedBy: mockInvitedBy,
        },
        isFetchingUser: false,
        fetchUser: jest.fn(),
    }),
}))
const mockOpenSupport = jest.fn()
jest.mock('@/features/attention/AttentionProvider', () => ({ useAttention: () => ({ state: { userId: 'user-a' } }) }))
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ openSupportWithMessage: mockOpenSupport }),
}))
jest.mock('@/utils/native-platform', () => ({
    ...jest.requireActual('@/utils/native-platform'),
    useNativePlatform: () => ({ isIOSNative: mockIOS }),
}))
const mockBack = jest.fn()
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => mockBack }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }))
jest.mock(
    'next/dynamic',
    () => () =>
        function InviteModal({
            inviteOffer,
            onClose,
            visible,
        }: {
            inviteOffer: unknown
            onClose: () => void
            visible: boolean
        }) {
            return (
                <button type="button" hidden={!visible} onClick={onClose}>
                    {inviteOffer ? 'Paid invitation' : 'Plain invitation'}
                </button>
            )
        }
)
jest.mock('@/components/Global/Icons/Icon', () => ({
    Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}))
// the header's maintenance banner reads app-wide attention state that this screen does not own
jest.mock('@/features/attention/AttentionBanner', () => ({ AttentionBanner: () => null }))
// the drawer's own chrome is vaul's; here an open drawer is plain dom so the test reads its content
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}))
// the header's own chrome is covered by its tests; here it is the title, back and the trailing slot
jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title, onPrev, rightElement }: { title?: string; onPrev?: () => void; rightElement?: ReactNode }) => (
        <div data-testid="nav-header">
            <button type="button" aria-label="Back" data-testid="nav-back" onClick={onPrev} />
            <p data-testid="nav-title">{title}</p>
            <div data-testid="nav-right">{rightElement}</div>
        </div>
    ),
}))

import { RewardsCircleScreen } from '../RewardsCircleScreen'
import { RewardsFriendsScreen } from '../RewardsFriendsScreen'
import { RewardsV3Screen } from '../RewardsV3Screen'

// the money switch is on unless a test turns it off; kill-switches-store.test.ts covers off, missing and failed answers
let mockOfferLive = true
let mockSwitchesAnswered = true
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => mockOfferLive,
    useKillSwitchesAnswered: () => mockSwitchesAnswered,
}))

const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`

function renderWith(data: RewardsResponse, Screen: () => ReactNode, searchParams = '') {
    mockRewards = data
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const onUrlUpdate = jest.fn()
    const tree = () => (
        <ToastProvider>
            <QueryClientProvider client={client}>
                <NuqsTestingAdapter hasMemory searchParams={searchParams} onUrlUpdate={onUrlUpdate}>
                    <Screen />
                </NuqsTestingAdapter>
            </QueryClientProvider>
        </ToastProvider>
    )
    const { rerender } = renderWithIntl(tree())
    return { refresh: () => rerender(tree()), onUrlUpdate }
}

async function renderScreen(data: RewardsResponse) {
    renderWith(data, RewardsV3Screen)
    return screen.findByTestId('rewards-balance')
}

/** people invited, from the rewards screen's header: the circle and every friend */
async function renderFriends(data: RewardsResponse) {
    renderWith(data, RewardsFriendsScreen)
    return screen.findByTestId('rewards-friends')
}

const navTitle = () => screen.getByTestId('nav-title')
const navRight = () => screen.getByTestId('nav-right')
/** the info icon in the header; its accessible name says which sheet it opens */
const headerInfo = (name: 'How rewards work' | 'How invites work') => within(navRight()).getByRole('button', { name })

// the wait and the life come from the config, not from a copy in the test
const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
const WAIT_TEXT = new RegExp(`\\b${plural(REFERRAL_V3_UNLOCK_WAIT_DAYS, 'day')}\\b`)
const LIFE_TEXT = new RegExp(`\\b${plural(REFERRAL_V3_REWARD_LIFE_MONTHS, 'month')}\\b`)

// a compact amount: "$20", never "$20.00" or "$200"
const compact = (amount: string) => `\\${amount}(?![.\\d])`
const OFFER_TITLE = (spend: string) => new RegExp(`When your friend\\s*spends ${compact(spend)}`)
const YOU_GET = (amount: string) => new RegExp(`You get\\s*${compact(amount)}`)
const FRIEND_GETS = (amount: string) => new RegExp(`Your friend gets\\s*${compact(amount)}`)

/** the user's own first-spend offer */
const MY_FRIEND_OFFER: NonNullable<RewardsResponse['myFriendOffer']> = {
    inviterHandle: 'kush',
    spentUsd: 64,
    targetUsd: 100,
    rewardUsd: 10,
    spendEndDate: '2027-02-06',
    state: 'IN_PROGRESS',
    unlocksAt: null,
}

const TEST_NOW = new Date(2026, 11, 15, 12, 0, 0)
const TEST_TOMORROW_ISO = new Date(2026, 11, 16, 9, 0, 0).toISOString()
const withLocalTomorrowLocked = (data: RewardsResponse): RewardsResponse => ({
    ...data,
    rewards: data.rewards.map((reward) =>
        reward.state === 'LOCKED' ? { ...reward, unlocksAt: TEST_TOMORROW_ISO } : reward
    ),
})

beforeAll(() => {
    // inside the season's offer window (30 nov 2026 to 7 jan 2027); only Date is faked, react-query keeps its timers
    jest.useFakeTimers({
        now: TEST_NOW,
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
})
afterAll(() => jest.useRealTimers())
beforeEach(() => {
    mockCountry = 'AR'
    mockInvitedBy = null
    mockIOS = false
    mockOfferLive = true
    mockSwitchesAnswered = true
    mockOpenSupport.mockClear()
})

describe('the balance card', () => {
    it('reads the amount first, then Rewards available, the first expiry on its own line and invite; the history is under the card', async () => {
        const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
        const amount = within(card).getByText('$30.00')
        const text = within(card).getByText('Rewards available')
        // konrad's review, 8 dec: the amount leads the card
        expect(amount.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(within(card).queryByText('To spend on card or QR')).not.toBeInTheDocument()
        // part of the balance expires first, so the line names the amount
        expect(within(card).getByTestId('rewards-expiry')).toHaveTextContent(/^\$20.00 expires 4 Mar$/)
        expect(within(card).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
        expect(within(card).queryByRole('button', { name: 'History' })).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$113\.18$/)
    })

    it('opens How rewards work from the info icon in the header, with the season dates and the config', async () => {
        await renderScreen(REWARDS_SCREEN_DEFAULT)
        expect(navTitle()).toHaveTextContent(/^Rewards$/)
        expect(within(navRight()).queryByRole('button', { name: 'How invites work' })).not.toBeInTheDocument()
        fireEvent.click(headerInfo('How rewards work'))
        const sheet = screen.getByTestId('rewards-how-it-works')
        // the season's dates: the last day a friend can sign up and the friend's spend cutoff, from GET /rewards
        expect(sheet).toHaveTextContent('Friends must sign up by 7 Jan.')
        expect(sheet).toHaveTextContent('Their spend counts until 6 Feb.')
        expect(sheet).toHaveTextContent(WAIT_TEXT)
        expect(sheet).toHaveTextContent(LIFE_TEXT)
        expect(sheet).toHaveTextContent('“Pending” takes longer.')
    })

    it('takes the dates on How rewards work from the season GET /rewards sends', async () => {
        await renderScreen({
            ...REWARDS_SCREEN_DEFAULT,
            season: { ...REWARDS_SCREEN_DEFAULT.season!, endDate: '2027-01-20', spendEndDate: '2027-03-01' },
        })
        fireEvent.click(headerInfo('How rewards work'))
        const sheet = screen.getByTestId('rewards-how-it-works')
        expect(sheet).toHaveTextContent('Friends must sign up by 20 Jan.')
        expect(sheet).toHaveTextContent('Their spend counts until 1 Mar.')
        expect(sheet).not.toHaveTextContent(/7 Jan|6 Feb/)
    })

    describe('Invite friends on the balance card', () => {
        it('opens the offer view: Invite friends title, How invites work, the offer from the season and Share invite', async () => {
            const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
            fireEvent.click(within(card).getByRole('button', { name: 'Invite friends' }))
            expect(navTitle()).toHaveTextContent(/^Invite friends$/)
            expect(within(navRight()).queryByRole('button', { name: 'How rewards work' })).not.toBeInTheDocument()
            // the balance gives way to the offer
            expect(screen.queryByText('$30.00')).not.toBeInTheDocument()
            expect(screen.queryByText('Rewards available')).not.toBeInTheDocument()
            expect(document.body).toHaveTextContent(OFFER_TITLE('$100'))
            expect(document.body).toHaveTextContent(YOU_GET('$20'))
            expect(document.body).toHaveTextContent(FRIEND_GETS('$10'))
            expect(screen.getByRole('button', { name: 'Share invite' }).closest('.app-arrival')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Invite friends' })).not.toBeInTheDocument()
            fireEvent.click(headerInfo('How invites work'))
            const sheet = screen.getByTestId('rewards-how-it-works')
            expect(sheet).toHaveTextContent('Your friend gets $10 and you get $20.')
            expect(sheet).toHaveTextContent(LIFE_TEXT)
            expect(sheet).toHaveTextContent(WAIT_TEXT)
            fireEvent.click(screen.getByRole('button', { name: 'See all targets' }))
            expect(screen.queryByTestId('rewards-how-it-works')).not.toBeInTheDocument()
            expect(screen.getByTestId('rewards-season-sheet')).toHaveTextContent('Your friend’s total spend')
        })

        it('uses the previous route for back from the invite screen', async () => {
            const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
            fireEvent.click(within(card).getByRole('button', { name: 'Invite friends' }))
            fireEvent.click(screen.getByTestId('nav-back'))
            expect(mockBack).toHaveBeenCalled()
        })

        it.each([
            ['GB', REWARDS_SCREEN_DEFAULT, 'Plain invitation'],
            ['AR', REWARDS_NEW_INVITER, 'Paid invitation'],
        ] as const)('keeps the %s invitation mounted for exit and counts a fresh open', async (country, data, name) => {
            mockCountry = country
            const card = await renderScreen(data)
            const invite = within(card).getByRole('button', { name: 'Invite friends' })
            fireEvent.click(invite)
            expect(card.closest('.app-arrival')).toBeNull()
            const modal = screen.getByRole('button', { name })
            fireEvent.click(modal)
            expect(modal).toBeInTheDocument()
            expect(modal).not.toBeVisible()
            fireEvent.click(invite)
            expect(screen.getByRole('button', { name })).not.toBe(modal)
            expect(modal).not.toBeInTheDocument()
        })

        it('names no inviter and draws no chain for an invited user', async () => {
            mockInvitedBy = 'marce'
            const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
            fireEvent.click(within(card).getByRole('button', { name: 'Invite friends' }))
            expect(screen.queryByTestId('rewards-invite-chain')).not.toBeInTheDocument()
            expect(screen.queryByText(/marce/)).not.toBeInTheDocument()
        })

        it('does not open a plain invitation or advertise next season while the switch is loading', async () => {
            mockOfferLive = false
            mockSwitchesAnswered = false
            renderWith(REWARDS_SCREEN_DEFAULT, RewardsV3Screen, '?invite=true')
            const card = await screen.findByTestId('rewards-balance')
            expect(screen.queryByRole('button', { name: 'Plain invitation' })).not.toBeInTheDocument()
            expect(screen.queryByTestId('rewards-next-season')).not.toBeInTheDocument()
            // Even if the request fails, sharing is possible. Dismissal leaves the link so a late answer cannot reopen it.
            mockBack.mockClear()
            fireEvent.click(within(card).getByRole('button', { name: 'Invite friends' }))
            fireEvent.click(await screen.findByRole('button', { name: 'Plain invitation' }))
            expect(mockBack).toHaveBeenCalledTimes(1)
        })

        it.each([false, true])('keeps history on top when a pending invite resolves to %s', async (live) => {
            mockOfferLive = false
            mockSwitchesAnswered = false
            const { refresh, onUrlUpdate } = renderWith(REWARDS_SCREEN_DEFAULT, RewardsV3Screen, '?invite=true')
            fireEvent.click(await screen.findByTestId('rewards-earned'))
            expect(screen.getByTestId('rewards-history-sheet')).toBeInTheDocument()

            await waitFor(() => expect(onUrlUpdate).toHaveBeenCalled())
            expect(onUrlUpdate.mock.calls[0][0].searchParams.has('invite')).toBe(false)
            mockSwitchesAnswered = true
            mockOfferLive = live
            refresh()
            expect(screen.getByTestId('rewards-history-sheet')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Plain invitation' })).not.toBeInTheDocument()
            expect(screen.queryByTestId('rewards-offer')).not.toBeInTheDocument()
            expect(screen.getByTestId('rewards-earned')).toBeInTheDocument()
        })

        it('does not open a plain invitation behind the explainer when a live offer is withdrawn', async () => {
            const { refresh } = renderWith(REWARDS_SCREEN_DEFAULT, RewardsV3Screen, '?invite=true')
            await screen.findByTestId('rewards-offer')
            fireEvent.click(headerInfo('How invites work'))
            mockOfferLive = false
            refresh()
            expect(screen.queryByTestId('rewards-offer')).not.toBeInTheDocument()
            expect(screen.getByTestId('rewards-how-it-works')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Plain invitation' })).not.toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
            expect(screen.queryByRole('button', { name: 'Plain invitation' })).not.toBeInTheDocument()
            fireEvent.click(screen.getByTestId('rewards-invite'))
            expect(await screen.findByRole('button', { name: 'Plain invitation' })).toBeInTheDocument()
        })

        it('opens the plain invitation once the switch has answered off', async () => {
            mockOfferLive = false
            renderWith(REWARDS_SCREEN_DEFAULT, RewardsV3Screen, '?invite=true')
            expect(await screen.findByRole('button', { name: 'Plain invitation' })).toBeInTheDocument()
            expect(screen.queryByTestId('rewards-offer')).not.toBeInTheDocument()
        })

        it('opens the neutral invitation directly from People invited when the campaign has stopped', async () => {
            mockBack.mockClear()
            renderWith({ ...REWARDS_SCREEN_DEFAULT, offerStopped: true }, RewardsV3Screen, '?invite=true')
            fireEvent.click(await screen.findByRole('button', { name: 'Plain invitation' }))
            expect(mockBack).toHaveBeenCalledTimes(1)
            expect(screen.queryByTestId('rewards-offer')).not.toBeInTheDocument()
        })

        it('names no money in an excluded country (uk)', async () => {
            mockCountry = 'GB'
            const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
            fireEvent.click(within(card).getByRole('button', { name: 'Invite friends' }))
            expect(navTitle()).toHaveTextContent(/^Rewards$/)
            expect(document.body).not.toHaveTextContent(/When your friend|You get|Your friend gets/)
            expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
            expect(screen.queryByTestId('rewards-next-season')).not.toBeInTheDocument()
        })
    })

    // R046: a reward dies at 03:00 in argentina on its expiry day, so the card names the day before, as the pushes do
    it.each([
        ['dies at 03:00 argentina time on 5 mar', '2027-03-05T06:00:00.000Z', '4 Mar'],
        ['dies at noon utc on 5 mar', '2027-03-05T12:00:00.000Z', '4 Mar'],
        ['dies late on 5 mar in argentina', '2027-03-06T02:00:00.000Z', '5 Mar'],
    ])('prints the last day the money can be used: %s', async (_when, expiresAt, day) => {
        const card = await renderScreen({
            ...REWARDS_SCREEN_DEFAULT,
            balance: { ...REWARDS_SCREEN_DEFAULT.balance, nextExpiry: { amountUsd: 20, expiresAt } },
        })
        expect(within(card).getByTestId('rewards-expiry')).toHaveTextContent(new RegExp(`^\\$20.00 expires ${day}$`))
    })

    it('shows no expiry line when nothing can expire', async () => {
        const card = await renderScreen({
            ...REWARDS_SCREEN_DEFAULT,
            balance: { ...REWARDS_SCREEN_DEFAULT.balance, nextExpiry: null },
        })
        expect(within(card).queryByTestId('rewards-expiry')).not.toBeInTheDocument()
    })

    it('drops the history list, the old invite earnings and the season line from the screen', async () => {
        await renderScreen(REWARDS_LEGACY)
        expect(screen.queryByTestId('rewards-history-preview')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-legacy-earned')).not.toBeInTheDocument()
        expect(screen.queryByText(/Earned from invites/)).not.toBeInTheDocument()
    })

    it('shows the old balance expiry for a migrated v2 user', async () => {
        await renderScreen(REWARDS_LEGACY)
        expect(screen.getByTestId('rewards-expiry')).toHaveTextContent(/^\$12\.40 expires 30 Dec$/)
    })

    it('seats no santa on the balance card, even in the christmas window, and pads it like any card', async () => {
        const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        expect(card).not.toHaveClass('pt-16')
        expect(card).not.toHaveClass('[@media_screen_and_(max-height:740px)]:pt-10')
    })
})

// Home can close its card for a week, so /rewards always keeps the user's own progress
describe('the friend-side offer card on /rewards', () => {
    const states: [string, NonNullable<RewardsResponse['myFriendOffer']>, string][] = [
        ['IN_PROGRESS', MY_FRIEND_OFFER, 'Spend $100 to get $10Card or QR payments · By 6 Feb$64 spent$36 to go'],
        [
            'LOCKED',
            { ...MY_FRIEND_OFFER, spentUsd: 100, state: 'LOCKED', unlocksAt: TEST_TOMORROW_ISO },
            '$10 rewardOn the wayReady tomorrow.',
        ],
        [
            'IN_REVIEW',
            { ...MY_FRIEND_OFFER, spentUsd: 100, state: 'IN_REVIEW' },
            '$10 rewardPendingWe are reviewing this reward.',
        ],
    ]
    const screens: [string, RewardsResponse][] = [
        ['with a balance', REWARDS_SCREEN_DEFAULT],
        ['on the empty offer', REWARDS_NEW_INVITER],
    ]
    it.each(
        states.flatMap(([state, offer, text]) =>
            screens.map(([where, data]) => [state, where, offer, data, text] as const)
        )
    )('%s, %s: is under the balance, with no close button', async (_state, _where, myFriendOffer, data, text) => {
        snoozeFriendOffer('user-a', friendOfferVersion(myFriendOffer), Date.now())
        const balance = await renderScreen({ ...data, myFriendOffer })
        const card = screen.getByTestId('home-friend-offer')
        expect(card.textContent).toBe(text)
        expect(balance.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(within(card).queryByRole('button', { name: /^Close/ })).not.toBeInTheDocument()
    })

    it.each<[string, Partial<RewardsResponse>]>([
        ['there is no such offer', { myFriendOffer: null }],
        ['the api does not say', {}],
        ['the offer is stopped', { myFriendOffer: MY_FRIEND_OFFER, offerStopped: true }],
    ])('is absent when %s', async (_why, over) => {
        await renderScreen({ ...REWARDS_SCREEN_DEFAULT, ...over })
        expect(screen.queryByTestId('home-friend-offer')).not.toBeInTheDocument()
    })

    it('is absent while the rewards load', () => {
        mockRewardsPending = true
        renderWith({ ...REWARDS_SCREEN_DEFAULT, myFriendOffer: MY_FRIEND_OFFER }, RewardsV3Screen)
        expect(screen.queryByTestId('home-friend-offer')).not.toBeInTheDocument()
        mockRewardsPending = false
    })
})

// decisions D2, D15, D7: the headline is what is left to spend, "Earned so far" opens a history that adds up to it
describe('left to spend and earned so far, on each side of the cutover', () => {
    // the first amount of a row: a usable reward prints its expiry after it
    const cents = (text: string | null) => Math.round(Number(text!.match(/\$([\d,.]+)/)![1].replace(/,/g, '')) * 100)
    /**
     * the rows of the open history that count as earned, in cents: every reward row plus the "Earned last
     * season" row. a payback is money spent; a refused reward shows only what was paid back from it, or no row
     */
    const historyCents = () =>
        [
            ...screen.queryAllByTestId(/^rewards-history-sheet-row-/),
            ...screen.queryAllByTestId('rewards-history-earned-last-season'),
        ]
            .filter((row) => !/QR payment|Card payment|Rewards expired|Not approved/.test(row.textContent!))
            .reduce((sum, row) => sum + cents(row.textContent), 0)

    it('before the cutover the money not claimed yet is the headline, with cents and no expiry', async () => {
        const card = await renderScreen(REWARDS_CUTOVER_MOST_UNCLAIMED.before)
        expect(within(card).getByText('$265.97')).toBeInTheDocument()
        expect(within(card).getByText('Rewards available')).toBeInTheDocument()
        expect(within(card).queryByTestId('rewards-expiry')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$275\.38$/)
    })

    it('before the cutover the history is empty, so the earned row has no chevron and takes no tap', async () => {
        await renderScreen(REWARDS_CUTOVER_MOST_UNCLAIMED.before)
        const row = screen.getByTestId('rewards-earned')
        expect(row).not.toHaveAttribute('role')
        expect(row).not.toHaveAttribute('tabindex')
        expect(within(row).queryByTestId('icon-chevron-right')).not.toBeInTheDocument()
        fireEvent.click(row)
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
    })

    it('after the cutover the earned row is a button with a chevron that opens the history', async () => {
        await renderScreen(REWARDS_CUTOVER_MOST_UNCLAIMED.after)
        const row = screen.getByTestId('rewards-earned')
        expect(row).toHaveAttribute('role', 'button')
        expect(within(row).getByTestId('icon-chevron-right')).toBeInTheDocument()
        fireEvent.click(row)
        expect(screen.getByTestId('rewards-history-sheet')).toBeInTheDocument()
    })

    it('after the cutover the same amount shows once: in the headline with its expiry, not added twice', async () => {
        const card = await renderScreen(REWARDS_CUTOVER_MOST_UNCLAIMED.after)
        expect(within(card).getByText('$265.97')).toBeInTheDocument()
        // the whole balance expires together, so the line names no amount
        expect(within(card).getByTestId('rewards-expiry')).toHaveTextContent(/^Expires 30 Dec$/)
        expect(document.body.textContent).not.toMatch(/531\.94/)
        // earned so far did not move with the balance
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$275\.38$/)
    })

    it.each([
        // the moved balance and what was earned before it are one row: $265.97 + $9.41
        ['earned $275.38, $265.97 moved', REWARDS_CUTOVER_MOST_UNCLAIMED.after, '$275.38', 'Partly spent', '$265.97'],
        ['earned $816.75, $0.02 moved', REWARDS_CUTOVER_MOST_CLAIMED.after, '$816.75', 'Partly spent', '$0.02'],
        ['the airdrop only', REWARDS_CUTOVER_AIRDROP_ONLY.after, '$10.00', 'Available', '$10.00'],
        ['rewards earned since, and a balance moved', REWARDS_LEGACY, '$23.18', 'Partly spent', '$12.40'],
    ])('the history rows add up to earned so far: %s', async (_who, data, lastSeason, status, left) => {
        await renderScreen(data)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        // no row of its own for the moved balance
        expect(screen.getByTestId('rewards-history-sheet')).not.toHaveTextContent('Added to Rewards')
        expect(screen.queryByTestId(/^rewards-history-sheet-row-legacy/)).not.toBeInTheDocument()
        // one row like the others: the moved balance's status, the amount earned and what is left of it
        const row = screen.getByTestId('rewards-history-earned-last-season')
        // money earned before the cutover is not left to spend, so that part makes the row partly spent
        expect(row).toHaveTextContent(new RegExp(`^Last season${status}\\${lastSeason}\\${left} leftexpires 30 Dec$`))
        expect(historyCents()).toBe(Math.round(data.earnedSoFarUsd * 100))
        expect(cents(screen.getByTestId('rewards-earned').textContent)).toBe(Math.round(data.earnedSoFarUsd * 100))
    })

    it('the history adds up to earned so far: paybacks stay out of the sum', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        expect(historyCents()).toBe(Math.round(REWARDS_EXAMPLE.earnedSoFarUsd * 100))
    })

    it('a refused reward strikes through the declined amount and explains the kept amount on tap', async () => {
        await renderScreen(REWARDS_FORFEITED_PART_SPENT)
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$12.00$/)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const row = screen.getByTestId(`rewards-history-sheet-row-${REWARDS_FORFEITED_PART_SPENT.rewards[0].id}`)
        expect(row).toHaveTextContent(/^anaNot approved\$8$/)
        expect(within(row).getByText('$8')).toHaveClass('line-through')
        fireEvent.click(row)
        const sheet = screen.getByTestId('rewards-not-approved')
        expect(within(sheet).getByText('$8 not approved')).toBeInTheDocument()
        expect(sheet).toHaveTextContent('$12 already paid back stays in your wallet. Support can say why.')
    })

    it('a refused reward with nothing paid back strikes through the full amount and shows the default refusal body', async () => {
        const data = {
            ...REWARDS_ALL_STATES,
            rewards: REWARDS_ALL_STATES.rewards.map((reward) =>
                reward.state === 'FORFEITED' ? { ...reward, spentUsd: 0 } : reward
            ),
            earnedSoFarUsd: 70,
        }
        await renderScreen(data)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const refused = data.rewards.find((reward) => reward.state === 'FORFEITED')!
        const row = screen.getByTestId(`rewards-history-sheet-row-${refused.id}`)
        expect(row).toHaveTextContent(/^tomNot approved\$20$/)
        expect(within(row).getByText('$20')).toHaveClass('line-through')
        fireEvent.click(row)
        const sheet = screen.getByTestId('rewards-not-approved')
        expect(within(sheet).getByText('$20 not approved')).toBeInTheDocument()
        expect(sheet).toHaveTextContent('This reward did not pass review. Support can say why.')
    })

    it('a user with money and nobody invited gets the balance card, not the offer card', async () => {
        const card = await renderScreen(REWARDS_CUTOVER_AIRDROP_ONLY.before)
        expect(within(card).getByText('$10.00')).toBeInTheDocument()
        expect(within(card).queryByTestId('rewards-offer')).not.toBeInTheDocument()
        expect(document.body).not.toHaveTextContent(/When your friend|Better with friends/)
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$10.00$/)
    })

    it('on the ios app shows the amount, the expiry and the earned row (decision D7)', async () => {
        mockIOS = true
        const card = await renderScreen(REWARDS_CUTOVER_MOST_UNCLAIMED.after)
        expect(within(card).getByText('$265.97')).toBeInTheDocument()
        expect(within(card).getByTestId('rewards-expiry')).toHaveTextContent(/^Expires 30 Dec$/)
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$275\.38$/)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        expect(screen.getByTestId('rewards-history-sheet')).toHaveTextContent('Last season')
    })

    it.each([
        ['before', REWARDS_CUTOVER_MOST_UNCLAIMED.before],
        ['after', REWARDS_CUTOVER_MOST_UNCLAIMED.after],
        ['live', REWARDS_LEGACY],
    ])('earned is never under what is left to spend: %s', (_when, data) => {
        expect(data.earnedSoFarUsd).toBeGreaterThanOrEqual(data.balance.availableUsd + (data.legacyPendingUsd ?? 0))
    })
})

describe('the season', () => {
    it('is a row with the last sign-up day under the balance card that opens the season sheet', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const row = screen.getByTestId('rewards-season')
        expect(row).toHaveTextContent(/^Navidad seasonFriends must sign up by 7 Jan$/)
        fireEvent.click(row)
        const sheet = screen.getByTestId('rewards-season-sheet')
        expect(sheet).toHaveTextContent('Your friend’s total spend')
        // every step GET /rewards sends, in order, in compact amounts: the first names both sides, each later one "another"
        expect(sheet).toHaveTextContent(/\$100(?![.\d])\s*Your friend gets \$10 and you get \$20\./)
        expect(sheet).toHaveTextContent(/\$250(?![.\d])\s*You get another \$10\./)
        expect(sheet.textContent!.indexOf('$100')).toBeLessThan(sheet.textContent!.indexOf('$250'))
        expect(sheet).not.toHaveTextContent(/\$\d+\.\d\d/)
        // which spend counts, and until when, from GET /rewards
        expect(sheet).toHaveTextContent('Card or QR payments · By 6 Feb')
        expect(sheet).not.toHaveTextContent('10 friends')
        expect(within(sheet).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
    })

    it('lists the steps GET /rewards sends, not a copy in the app', async () => {
        const season = {
            ...REWARDS_EXAMPLE.season!,
            steps: [...REWARDS_EXAMPLE.season!.steps, { spendUsd: 500, inviterRewardUsd: 15 }],
        }
        await renderScreen({ ...REWARDS_EXAMPLE, season })
        fireEvent.click(screen.getByTestId('rewards-season'))
        const sheet = screen.getByTestId('rewards-season-sheet')
        expect(sheet).toHaveTextContent(/\$100(?![.\d])\s*Your friend gets \$10 and you get \$20\./)
        expect(sheet).toHaveTextContent(/\$250(?![.\d])\s*You get another \$10\./)
        expect(sheet).toHaveTextContent(/\$500(?![.\d])\s*You get another \$15\./)
        expect(sheet.textContent!.indexOf('$250')).toBeLessThan(sheet.textContent!.indexOf('$500'))
    })

    it('takes the first step from the season too', async () => {
        const season = {
            ...REWARDS_EXAMPLE.season!,
            steps: [{ spendUsd: 50, inviterRewardUsd: 15 }, ...REWARDS_EXAMPLE.season!.steps.slice(1)],
        }
        await renderScreen({ ...REWARDS_EXAMPLE, season })
        fireEvent.click(screen.getByTestId('rewards-season'))
        const sheet = screen.getByTestId('rewards-season-sheet')
        expect(sheet).toHaveTextContent(/\$50(?![.\d])\s*You get \$15\./)
        expect(sheet).not.toHaveTextContent('Your friend gets')
        expect(sheet).not.toHaveTextContent(/you get \$20/)
    })

    it('becomes a "Next season" row, with no tap and no date, once the offer is stopped', async () => {
        await renderScreen({ ...REWARDS_EXAMPLE, offerStopped: true })
        expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
        const row = screen.getByTestId('rewards-next-season')
        expect(row).toHaveTextContent(/^Next seasonComing soon$/)
        expect(row).not.toHaveAttribute('role', 'button')
    })
})

describe('the history', () => {
    it('groups Waiting rows at the top (no tooltips) and dated transaction rows below with expired deductions and struck-through refusals', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const sheet = screen.getByTestId('rewards-history-sheet')
        const waiting = within(sheet).getByTestId('rewards-history-waiting')
        expect(within(waiting).getByText('Waiting')).toBeInTheDocument()
        expect(
            within(waiting)
                .getAllByTestId(/^rewards-history-sheet-row-/)
                .map((r) => r.textContent)
        ).toEqual(['miaPending$20', 'samOn the way$20'])
        // no (i) tooltip icon on history rows
        expect(within(sheet).queryByTestId(`reward-history-tooltip-${id(3)}`)).not.toBeInTheDocument()
        expect(within(sheet).queryByTestId(`reward-history-tooltip-${id(1)}`)).not.toBeInTheDocument()
        // no Available / Partly spent / Spent / Expired badges on approved reward rows
        for (const word of ['Available', 'Partly spent', 'Spent', 'Expired']) {
            expect(within(sheet).queryByText(word)).not.toBeInTheDocument()
        }
        // refused, approved, expired deduction, and original credit rows sit in dated groups
        expect(within(sheet).getByTestId(`rewards-history-sheet-row-${id(12)}`)).toHaveTextContent('tomNot approved$15')
        expect(within(sheet).getByTestId(`rewards-history-sheet-row-${id(5)}`)).toHaveTextContent(
            'benInvite reward+$20'
        )
        expect(within(sheet).getByTestId(`rewards-history-sheet-row-${id(11)}-expired`)).toHaveTextContent(
            'Rewards expiredUnused rewards−$10'
        )
        expect(within(sheet).getByTestId(`rewards-history-sheet-row-${id(11)}`)).toHaveTextContent(
            'benInvite reward+$10'
        )
    })

    it('groups waiting rows under Waiting and dated transactions under Today / Yesterday / formatted date with Last season at the bottom', async () => {
        // no old balance waits to move, so the last row is a record with no badge
        await renderScreen({ ...withLocalTomorrowLocked(REWARDS_EXAMPLE), legacyPendingUsd: 0 })
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$1,223\.18$/)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const waiting = screen.getByTestId('rewards-history-waiting')
        const waitingRows = within(waiting).getAllByTestId(/^rewards-history-sheet-row-/)
        expect(waitingRows.map((row) => row.textContent)).toEqual([
            'QR paymentPending$2.50',
            'miaPending$20',
            'miaOn the way$10',
            'samOn the way$20',
        ])
        expect(waitingRows[0]).toHaveClass('rounded-t-sm')
        for (const row of waitingRows.slice(1)) expect(row).toHaveClass('border-t-0')
        // paid payback shows negative compact amount under its date group
        expect(screen.getByTestId('rewards-history-sheet-row-00000000-0000-4000-8000-000000000302')).toHaveTextContent(
            'Card paymentRewards used−$20'
        )
        // what was earned before closes the list in its own group
        const last = screen.getByTestId('rewards-history-earned-last-season')
        expect(last).toHaveClass('rounded-sm')
        // no balance moved: a record with no status word. an invisible copy of the two lines makes the row as
        // tall as the rest, and the title is centred over it, so it sits level with the amount
        expect(last).toHaveTextContent(/^Last season \$93\.18$/)
        const ghost = last.querySelector('.invisible')
        expect(ghost).toHaveAttribute('aria-hidden')
        expect(ghost).toHaveClass('col-start-1', 'row-start-1', 'flex-col', 'gap-0.5')
        expect(ghost?.children).toHaveLength(2)
        expect(ghost?.parentElement).toHaveClass('grid', 'items-center')
        expect(within(last).getByText('Last season').parentElement).toHaveClass('col-start-1', 'row-start-1')
        // a row with a badge has no copy
        expect(waitingRows[1].querySelector('.invisible')).not.toBeInTheDocument()
        // its tap opens the breakdown
        expect(last).toHaveAttribute('role', 'button')
    })

    it('renders Today and Yesterday date headers for recent settled history rows', async () => {
        const todayIso = new Date(2026, 11, 15, 9, 0, 0).toISOString()
        const yesterdayIso = new Date(2026, 11, 14, 15, 0, 0).toISOString()
        const data: RewardsResponse = {
            ...REWARDS_ALL_STATES,
            rewards: [
                {
                    ...REWARDS_ALL_STATES.rewards[2], // FORFEITED tom ($5 kept of $20 -> $15 declined)
                    closedAt: todayIso,
                },
                {
                    ...REWARDS_ALL_STATES.rewards[3], // AVAILABLE ben ($20)
                    unlocksAt: yesterdayIso,
                },
            ],
            paybacks: [
                {
                    paymentId: 'pay-yesterday',
                    paymentKind: 'QR_PAY',
                    amountUsd: 25,
                    state: 'PAID',
                    at: yesterdayIso,
                },
            ],
        }
        await renderScreen(data)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const sheet = screen.getByTestId('rewards-history-sheet')
        expect(within(sheet).getByText('Today')).toBeInTheDocument()
        expect(within(sheet).getByText('Yesterday')).toBeInTheDocument()
        expect(within(sheet).getByTestId('rewards-history-sheet-row-pay-yesterday')).toHaveTextContent(
            'QR paymentRewards used−$25'
        )
    })

    it('never prints per-row expiry or Partly spent badges on approved reward rows in history', async () => {
        const data = {
            ...REWARDS_ALL_STATES,
            rewards: REWARDS_ALL_STATES.rewards.map((reward) =>
                reward.state === 'AVAILABLE' ? { ...reward, spentUsd: 5 } : reward
            ),
        }
        await renderScreen(data)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const sheet = screen.getByTestId('rewards-history-sheet')
        expect(screen.getByTestId(`rewards-history-sheet-row-${id(5)}`)).toHaveTextContent(/^benInvite reward\+\$20$/)
        expect(within(sheet).queryByText(/Expires 4 Mar|Partly spent|Available/)).not.toBeInTheDocument()
    })

    it.each([
        ['partly spent', { spentUsd: 1 }, /^Last seasonPartly spent\$23\.18\$10\.40 leftexpires 30 Dec$/],
        [
            'expiring soon',
            { state: 'EXPIRING' as const },
            /^Last seasonExpiring soon\$23\.18\$12\.40 leftexpires 30 Dec$/,
        ],
        ['spent', { state: 'SPENT' as const }, /^Last seasonSpent\$23\.18$/],
        // the $10.78 paid out before the move counts as spent
        ['expired', { state: 'EXPIRED' as const }, /^Last seasonSpent and expired\$23\.18\$12\.40 expired$/],
    ])('"Last season" follows the moved balance: %s', async (_what, over, text) => {
        await renderScreen({
            ...REWARDS_LEGACY,
            rewards: REWARDS_LEGACY.rewards.map((reward) =>
                reward.reason === 'REFERRAL_INVITER' ? reward : { ...reward, ...over }
            ),
        })
        fireEvent.click(screen.getByTestId('rewards-earned'))
        expect(screen.getByTestId('rewards-history-earned-last-season')).toHaveTextContent(text)
    })

    it('"Last season" reads "Not moved yet" while an old balance waits to move, and the breakdown counts it as left', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const row = screen.getByTestId('rewards-history-earned-last-season')
        expect(row).toHaveTextContent(/^Last seasonNot moved yet\$93\.18\$12\.40 moves soon$/)
        // the api counts the waiting $12.40 in earnedBeforeUsd; it was not paid out (Chip, ui#4588)
        fireEvent.click(row)
        const sheet = screen.getByTestId('rewards-last-season-sheet')
        expect(Array.from(sheet.querySelectorAll('.ds-data-row')).map((r) => r.textContent)).toEqual([
            'Paid out before the move$80.78',
            'Left to spend$12.40',
        ])
    })

    it('"Last season" keeps its title and badge on one line; what is left is two segments that may wrap', async () => {
        await renderScreen(REWARDS_LEGACY)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const row = screen.getByTestId('rewards-history-earned-last-season')
        expect(within(row).getByText('Last season')).toHaveClass('whitespace-nowrap')
        expect(within(row).getByText('Partly spent').closest('.whitespace-nowrap')).toBeInTheDocument()
        // the left column never shrinks; the trailing column takes the width that remains
        expect(row.firstElementChild).toHaveClass('shrink-0')
        expect(row.lastElementChild).toHaveClass('min-w-0', 'shrink')
        const left = within(row).getByTestId('last-season-left')
        const expires = within(row).getByTestId('last-season-expires')
        expect(left).toHaveTextContent(/^\$12\.40 left$/)
        expect(expires).toHaveTextContent(/^expires 30 Dec$/)
        // each segment stays whole; the day wraps under the amount when both do not fit
        expect(left).toHaveClass('whitespace-nowrap')
        expect(expires).toHaveClass('whitespace-nowrap')
        expect(left.parentElement).toHaveClass('flex-wrap', 'justify-end')
    })

    it('a tap on "Last season" opens its breakdown: zero rows hidden, except what is left', async () => {
        await renderScreen({
            ...REWARDS_LEGACY,
            rewards: REWARDS_LEGACY.rewards.map((reward) =>
                reward.reason === 'LEGACY_REFERRAL' ? { ...reward, spentUsd: 2 } : reward
            ),
        })
        fireEvent.click(screen.getByTestId('rewards-earned'))
        fireEvent.click(screen.getByTestId('rewards-history-earned-last-season'))
        // one sheet at a time
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
        const sheet = screen.getByTestId('rewards-last-season-sheet')
        expect(within(sheet).getByText('Earned last season')).toBeInTheDocument()
        const rows = Array.from(sheet.querySelectorAll('.ds-data-row'))
        expect(rows.map((row) => row.textContent)).toEqual([
            'Paid out before the move$10.78',
            'Spent since the move$2.00',
            'Left to spend$10.40',
            'Last day30 Dec',
        ])
        // text labels wrap instead of pushing the value out on narrow screens
        for (const row of rows) {
            expect(row.querySelector('.ds-data-row-label')?.parentElement).toHaveClass('min-w-0', 'flex-1')
            expect(row.querySelector('.ds-data-row-value')).toHaveClass('shrink-0')
        }
    })

    it('the breakdown names each last day when what is left expires on two days', async () => {
        await renderScreen({
            ...REWARDS_LEGACY,
            rewards: REWARDS_LEGACY.rewards.map((reward) =>
                reward.reason === 'LEGACY_AIRDROP' ? { ...reward, expiresAt: '2027-01-21T12:00:00.000Z' } : reward
            ),
        })
        fireEvent.click(screen.getByTestId('rewards-earned'))
        // the total left and the first day, with no "from"
        const row = screen.getByTestId('rewards-history-earned-last-season')
        expect(within(row).getByTestId('last-season-left')).toHaveTextContent(/^\$12\.40 left$/)
        expect(within(row).getByTestId('last-season-expires')).toHaveTextContent(/^expires 30 Dec$/)
        expect(row).not.toHaveTextContent(/from/)
        fireEvent.click(screen.getByTestId('rewards-history-earned-last-season'))
        const sheet = screen.getByTestId('rewards-last-season-sheet')
        const rows = Array.from(sheet.querySelectorAll('.ds-data-row'))
        expect(rows.map((r) => r.textContent)).toEqual([
            'Paid out before the move$10.78',
            'Left to spend$12.40',
            '$8.40Last day 30 Dec',
            '$4.00Last day 20 Jan',
        ])
        // multi-day rows have short dollar labels and leave the width to the date value
        for (const r of rows.slice(0, 2)) {
            expect(r.querySelector('.ds-data-row-label')?.parentElement).toHaveClass('flex-1')
        }
        for (const r of rows.slice(2)) {
            expect(r.querySelector('.ds-data-row-label')?.parentElement).not.toHaveClass('flex-1')
        }
    })

    it('opens How rewards work from an On the way row, with the wait from the config and the Pending timing', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        fireEvent.click(screen.getByTestId(`rewards-history-sheet-row-${id(3)}`))
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
        const sheet = screen.getByTestId('rewards-how-it-works')
        expect(sheet).toHaveTextContent(WAIT_TEXT)
        expect(sheet).toHaveTextContent(LIFE_TEXT)
        expect(sheet).toHaveTextContent('“Pending” takes longer.')
    })

    it('opens the refusal sheet from a Not approved row, explains any kept amount, and its button opens support', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        fireEvent.click(screen.getByTestId(`rewards-history-sheet-row-${id(12)}`))
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
        const sheet = screen.getByTestId('rewards-not-approved')
        // $5 of the $20 was paid back before the refusal, so $15 was declined and $5 stays in wallet
        expect(within(sheet).getByText('$15 not approved')).toBeInTheDocument()
        expect(sheet).toHaveTextContent('$5 already paid back stays in your wallet. Support can say why.')
        fireEvent.click(within(sheet).getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('rewards-not-approved')).not.toBeInTheDocument()
    })
})

describe('people invited', () => {
    it('leads each friend row with waiting or earned reward amounts (no pills), smart-sorted to the top 3', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const friends = screen.getByTestId('rewards-friends')
        expect(within(friends).getByTestId('rewards-friend-sam')).toHaveTextContent(/^sam\$20 on the way$/)
        expect(within(friends).getByTestId('rewards-friend-mia')).toHaveTextContent(/^mia\$20 under review$/)
        expect(within(friends).getByTestId('rewards-friend-tom')).toHaveTextContent(/^tomSigned up$/)
        // the home lists the first 3; the header line opens every friend
        expect(within(friends).queryByTestId('rewards-friend-ben')).not.toBeInTheDocument()
        const header = screen.getByTestId('rewards-friends-header')
        expect(header).toHaveAttribute('href', '/rewards/friends')
        // the home activity header: the title with the count past the 3 shown, then a chevron, and no "See all"
        expect(header).toHaveTextContent(/^People invited \(4\)$/)
        expect(within(header).getByRole('heading', { name: 'People invited (4)' })).toHaveClass('text-heading-card')
        expect(header.lastElementChild).toHaveClass('size-10')
        // the 40px line takes taps on 44px: 2px more above and below, with no change to how it looks
        expect(header).toHaveClass('relative', 'after:absolute', 'after:inset-x-0', 'after:-inset-y-0.5')
    })

    it('hides PRE_SEASON_PASSED friends from the /rewards 3-row preview when eligible friends exist', async () => {
        const [, , tom] = REWARDS_EXAMPLE.friends
        const preSeason = {
            ...tom,
            id: 'maria',
            handle: 'maria_b',
            status: 'ACTIVE' as const,
            nextStep: null,
            allStepsDone: false,
            eligibility: 'PRE_SEASON_PASSED' as const,
        }
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [preSeason, tom], rewards: [] })
        expect(screen.getByTestId('rewards-friend-tom')).toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-maria_b')).not.toBeInTheDocument()
    })

    it('names no next step until money is on for this user: each friend reads by activity, with no ring', async () => {
        mockOfferLive = false
        await renderScreen(REWARDS_EXAMPLE)
        const friends = screen.getByTestId('rewards-friends')
        expect(within(friends).getByTestId('rewards-friend-sam')).toHaveTextContent(/^samActive$/)
        expect(within(friends).getByTestId('rewards-friend-tom')).toHaveTextContent(/^tomSigned up$/)
        expect(friends.textContent).not.toMatch(/Next|→|\$/)
        expect(within(friends).queryByTestId('friend-progress-ring')).not.toBeInTheDocument()
        fireEvent.click(within(friends).getByTestId('rewards-friend-sam'))
        expect(screen.getByTestId('rewards-friend-sheet').textContent).not.toMatch(/Next|\+\$10/)
    })

    it('smart-sorts waiting and progressing friends ahead of signed up and done friends', async () => {
        const [sam, mia, tom, ben] = REWARDS_EXAMPLE.friends
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [ben, tom, sam, mia] })
        const rows = within(screen.getByTestId('rewards-friends')).getAllByRole('button')
        expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
            'rewards-friend-sam',
            'rewards-friend-mia',
            'rewards-friend-tom',
        ])
    })

    it('links the header to People invited for a single friend too', async () => {
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [REWARDS_EXAMPLE.friends[0]] })
        expect(screen.getByTestId('rewards-friends-header')).toHaveTextContent(/^People invited$/)
    })

    it('names no count while every friend fits in the 3 shown', async () => {
        await renderScreen({ ...REWARDS_EXAMPLE, friends: REWARDS_EXAMPLE.friends.slice(0, 3) })
        expect(screen.getByTestId('rewards-friends-header')).toHaveTextContent(/^People invited$/)
    })

    // R058: the api marks a friend who finished every step; an ineligible friend reads "Not eligible this season"
    it('shows "Not eligible this season" for a friend the offer cannot pay, never "All steps done"', async () => {
        const [sam, mia, tom] = REWARDS_EXAMPLE.friends
        await renderFriends({
            ...REWARDS_EXAMPLE,
            friends: [sam, mia, { ...tom, nextStep: null, eligibility: 'PRE_SEASON_PASSED' }],
        })
        expect(screen.getByTestId('rewards-friend-tom')).toHaveTextContent(/^tomNot eligible this season$/)
        expect(screen.getByTestId('rewards-friends').textContent).not.toMatch(/All steps done/)
    })

    it('leads completed friends with "$X earned" on People invited with a link to the offer', async () => {
        await renderFriends(REWARDS_EXAMPLE)
        expect(screen.getByTestId('rewards-friend-ben')).toHaveTextContent(/^ben\$1,050 earned$/)
        expect(screen.getByRole('link', { name: 'Invite friends' })).toHaveAttribute('href', '/rewards?invite=true')
    })

    it('draws the progress ring toward the next step and never draws a green active dot on list avatars', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const sam = screen.getByTestId('rewards-friend-sam')
        expect(within(sam).getByTestId('friend-progress-ring')).toBeInTheDocument()
        expect(within(sam).queryByRole('img', { name: 'Active' })).not.toBeInTheDocument()
        const tom = screen.getByTestId('rewards-friend-tom')
        expect(within(tom).queryByTestId('friend-progress-ring')).not.toBeInTheDocument()
        expect(within(tom).queryByRole('img', { name: 'Active' })).not.toBeInTheDocument()
    })

    it('reads each friend by activity once the offer is stopped, with no ring', async () => {
        await renderScreen({ ...REWARDS_EXAMPLE, offerStopped: true })
        expect(screen.getByTestId('rewards-friend-sam')).toHaveTextContent(/^samActive$/)
        expect(screen.getByTestId('rewards-friend-tom')).toHaveTextContent(/^tomSigned up$/)
        expect(screen.queryByTestId('friend-progress-ring')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-friends')).not.toHaveTextContent('$')
    })

    it('opens the friend sheet: All steps done header, milestones without Spent badges, and Earned this season', async () => {
        await renderFriends(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-ben'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).not.toHaveTextContent('Activity')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^benAll steps done$/)
        expect(sheet).toHaveTextContent('$20 for $100 spent')
        expect(sheet).toHaveTextContent('+$10 for $250 spent')
        expect(within(sheet).queryByText('Spent')).not.toBeInTheDocument()
        expect(within(sheet).queryByText('Available')).not.toBeInTheDocument()
        expect(within(sheet).getByTestId('rewards-friend-earned')).toHaveTextContent(/^Earned this season\$1,050$/)
        expect(sheet).toHaveClass('gap-4')
        expect(within(sheet).queryByText('On the way')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-next-step')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-under-review')).not.toBeInTheDocument()
    })

    it('hides the total row when all steps are done but the $10 reward is still On the way', async () => {
        const [, , , ben] = REWARDS_EXAMPLE.friends
        const ivyRewards = [
            {
                ...REWARDS_EXAMPLE.rewards[4],
                id: id(90),
                friendId: ben.id,
                amountUsd: 20,
                state: 'SPENT' as const,
            },
            {
                ...REWARDS_EXAMPLE.rewards[2],
                id: id(91),
                friendId: ben.id,
                amountUsd: 10,
                state: 'LOCKED' as const,
            },
        ]
        await renderFriends({
            ...REWARDS_EXAMPLE,
            friends: [{ ...ben, id: ben.id, handle: 'ivy', allStepsDone: true, eligibility: 'ALL_STEPS_DONE' }],
            rewards: ivyRewards,
        })
        fireEvent.click(screen.getByTestId('rewards-friend-ivy'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^ivyAll steps done$/)
        expect(sheet).toHaveTextContent('$20 for $100 spent')
        expect(within(sheet).queryByText('Spent')).not.toBeInTheDocument()
        expect(sheet).toHaveTextContent('+$10 for $250 spentOn the way')
        expect(within(sheet).queryByTestId('rewards-friend-earned')).not.toBeInTheDocument()
    })

    it('shows "$20 for $100 spent" with On the way + DS tooltip (no timing), and "+$10 for $250 spent" + later helper', async () => {
        await renderScreen(withLocalTomorrowLocked(REWARDS_EXAMPLE))
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^samSpent \$100 or more$/)
        expect(within(sheet).queryByRole('img', { name: 'Active' })).not.toBeInTheDocument()
        expect(sheet).toHaveTextContent('$20 for $100 spentOn the way')
        expect(sheet).not.toHaveTextContent(/Ready tomorrow|Ready soon|Next:/)
        fireEvent.click(screen.getByTestId(`friend-sheet-unlocking-tooltip-${id(2)}`))
        expect(screen.getByRole('tooltip')).toHaveTextContent('Rewards take about 1 day before you can spend them.')
        expect(within(sheet).queryByTestId('rewards-friend-earned')).not.toBeInTheDocument()
        const next = screen.getByTestId('rewards-friend-next-step')
        expect(next).toHaveTextContent('+$10 for $250 spent')
        expect(next).toHaveTextContent('Card or QR payments count.')
    })

    it('shows completed first milestone without Available badge + toward $250 with the later helper line', async () => {
        const [sam] = REWARDS_EXAMPLE.friends
        const availableReward = {
            ...REWARDS_EXAMPLE.rewards[4],
            id: id(92),
            friendId: sam.id,
            amountUsd: 20,
            state: 'AVAILABLE' as const,
        }
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [sam], rewards: [availableReward] })
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^samSpent \$100 or more$/)
        expect(sheet).toHaveTextContent('$20 for $100 spent')
        expect(within(sheet).queryByText('Available')).not.toBeInTheDocument()
        const next = screen.getByTestId('rewards-friend-next-step')
        expect(next).toHaveTextContent('+$10 for $250 spent')
        expect(next).toHaveTextContent('Card or QR payments count.')
    })

    it('shows a held reward with Pending badge (no tooltip) and info Callout', async () => {
        await renderScreen(withLocalTomorrowLocked(REWARDS_EXAMPLE))
        fireEvent.click(screen.getByTestId('rewards-friend-mia'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^miaSpent \$100 or more$/)
        expect(sheet).toHaveTextContent('$20 rewardPending')
        expect(within(sheet).getAllByText('Pending')).toHaveLength(1)
        expect(sheet).toHaveTextContent('$10 rewardOn the way')
        expect(sheet).not.toHaveTextContent(/Ready tomorrow/)
        expect(screen.getByTestId('rewards-friend-under-review')).toHaveTextContent(
            'We are reviewing this reward. No action needed, and we will notify you once it is ready.'
        )
    })

    it('says both sides of the first target in one sentence, hides the $250 step, and shows Remind for a $0 signed-up friend', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-tom'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^tomSigned up$/)
        expect(sheet).toHaveTextContent('When tom spends $100, they get $10 and you get $20.')
        expect(sheet).not.toHaveTextContent(/Earn \$20|\$10 back/)
        expect(sheet).not.toHaveTextContent('+$10 for $250 spent')
        expect(sheet).not.toHaveTextContent(/Next:|Then:/)
        expect(within(sheet).getByRole('progressbar')).toBeInTheDocument()
        expect(within(sheet).getByRole('button', { name: 'Remind tom' })).toBeInTheDocument()
        expect(within(sheet).queryByRole('button', { name: /offer/ })).not.toBeInTheDocument()
    })

    it('does not offer a friend reward or a reminder at a different inviter threshold', async () => {
        const [, , tom] = REWARDS_EXAMPLE.friends
        const season = {
            ...REWARDS_EXAMPLE.season!,
            steps: [{ spendUsd: 50, inviterRewardUsd: 15 }, ...REWARDS_EXAMPLE.season!.steps.slice(1)],
        }
        await renderScreen({
            ...REWARDS_EXAMPLE,
            season,
            friends: [{ ...tom, nextStep: { spendUsd: 50, inviterRewardUsd: 15, progress: 0 } }],
            rewards: [],
        })
        fireEvent.click(screen.getByTestId('rewards-friend-tom'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('$15 for $50 spent')
        expect(sheet).not.toHaveTextContent(/they get|Remind|\$10/)
    })

    it('keeps the sentence and the money out of the sheet in an excluded country (uk)', async () => {
        mockCountry = 'GB'
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-tom'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).not.toHaveTextContent(/they get|you get/)
        expect(within(sheet).queryByRole('button', { name: 'Remind tom' })).not.toBeInTheDocument()
    })

    it('keeps the first-target sentence and Remind when a friend under $100 has progress above 0', async () => {
        const [, , tom] = REWARDS_EXAMPLE.friends
        const maya = {
            ...tom,
            id: 'maya',
            handle: 'maya',
            status: 'ACTIVE' as const,
            spendBand: 'UNDER_100' as const,
            nextStep: { spendUsd: 100, inviterRewardUsd: 20, progress: 0.6 },
        }
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [maya], rewards: [] })
        expect(screen.getByTestId('rewards-friend-maya')).toHaveTextContent(/^mayaSpent under \$100$/)
        fireEvent.click(screen.getByTestId('rewards-friend-maya'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^mayaSpent under \$100$/)
        expect(sheet).toHaveTextContent('When maya spends $100, they get $10 and you get $20.')
        expect(sheet).not.toHaveTextContent('+$10 for $250 spent')
        expect(within(sheet).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60')
        expect(within(sheet).getByRole('button', { name: 'Remind maya' })).toBeInTheDocument()
    })

    it('shows highest target reached in list and API-backed pre-sweep On the way rows in sheet before daily sweep', async () => {
        const [, , tom] = REWARDS_EXAMPLE.friends
        const elena = {
            ...tom,
            id: 'elena',
            handle: 'elena_mx',
            status: 'ACTIVE' as const,
            spendBand: 'FROM_100_TO_10K' as const,
            nextStep: null,
            pendingSteps: [
                { spendUsd: 100, inviterRewardUsd: 20 },
                { spendUsd: 250, inviterRewardUsd: 10 },
            ],
            eligibility: 'ELIGIBLE' as const,
        }
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [elena], rewards: [] })
        expect(screen.getByTestId('rewards-friend-elena_mx')).toHaveTextContent(/^elena_mx\$250 target reached$/)
        fireEvent.click(screen.getByTestId('rewards-friend-elena_mx'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        const preSweepRows = within(sheet).getAllByTestId('rewards-friend-presweep')
        expect(preSweepRows).toHaveLength(2)
        expect(preSweepRows[0]).toHaveTextContent(/^\$20 for \$100 spentOn the way$/)
        expect(preSweepRows[1]).toHaveTextContent(/^\+\$10 for \$250 spentOn the way$/)
        expect(within(sheet).queryByTestId('rewards-friend-ineligible')).not.toBeInTheDocument()
    })

    it('uses REFERRAL_V3_SPEND_END_DATE (6 Feb) for Remind when season is null, and the text says no "back"', async () => {
        const [, , tom] = REWARDS_EXAMPLE.friends
        const shareSpy = jest.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'share', { value: shareSpy, configurable: true })

        await renderScreen({ ...REWARDS_EXAMPLE, season: null, friends: [tom], rewards: [] })
        fireEvent.click(screen.getByTestId('rewards-friend-tom'))
        fireEvent.click(within(screen.getByTestId('rewards-friend-sheet')).getByRole('button', { name: 'Remind tom' }))
        await Promise.resolve()
        expect(shareSpy).toHaveBeenCalledTimes(1)
        const { text } = shareSpy.mock.calls[0][0] as { text: string }
        // the friend's reward, their target and their last spend day, all from the config here
        expect(text).toMatch(/\$10(?!\d|\.\d)/)
        expect(text).toMatch(/\$100(?![.\d])/)
        expect(text).toContain('6 Feb')
        expect(text).not.toMatch(/\bback\b/i)
    })

    it('renders Callout in FriendSheet only for PRE_SEASON_PASSED and omits unreviewed ineligible reasons', async () => {
        const [, , tom] = REWARDS_EXAMPLE.friends
        const preSeason = {
            ...tom,
            id: 'f-pre',
            handle: 'maria_b',
            nextStep: null,
            allStepsDone: false,
            eligibility: 'PRE_SEASON_PASSED' as const,
        }
        const other = {
            ...tom,
            id: 'f-other',
            handle: 'liam_uk',
            nextStep: null,
            allStepsDone: false,
            eligibility: 'UNSUPPORTED_REGION' as const,
        }
        await renderFriends({ ...REWARDS_EXAMPLE, friends: [preSeason, other], rewards: [] })
        fireEvent.click(screen.getByTestId('rewards-friend-maria_b'))
        expect(screen.getByTestId('rewards-friend-ineligible')).toHaveTextContent(
            'Does not qualify for this season. Already reached $250 before the season started.'
        )
        // an ineligible friend is promised nothing and gets no reminder
        expect(screen.getByTestId('rewards-friend-sheet')).not.toHaveTextContent(/they get|you get/)
        expect(screen.queryByRole('button', { name: /^Remind / })).not.toBeInTheDocument()

        fireEvent.click(screen.getByTestId('rewards-friend-liam_uk'))
        expect(screen.queryByTestId('rewards-friend-ineligible')).not.toBeInTheDocument()
    })
})

describe('your circle', () => {
    it('is not on the rewards home', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        expect(screen.queryByRole('group', { name: 'Circle of friends' })).not.toBeInTheDocument()
    })

    it('sits above every friend on People invited', async () => {
        const friends = await renderFriends(REWARDS_EXAMPLE)
        const circle = screen.getByRole('group', { name: 'Circle of friends' })
        expect(circle.compareDocumentPosition(friends) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(within(friends).getAllByRole('button')).toHaveLength(4)
        expect(screen.getByTestId('rewards-friend-sam')).toHaveTextContent(/^sam\$20 on the way$/)
    })

    it('the friend sheet has no Activity or Invited row (Konrad, 8 Dec)', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        expect(screen.getByTestId('rewards-friend-sheet')).not.toHaveTextContent(/Activity|Invited/)
    })
})

describe('empty', () => {
    it('lands on the offer where the offer runs: both sides in compact amounts, Invite friends and the season row', async () => {
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(navTitle()).toHaveTextContent(/^Rewards$/)
        expect(card).toHaveTextContent(OFFER_TITLE('$100'))
        expect(card).toHaveTextContent(YOU_GET('$20'))
        expect(card).toHaveTextContent(FRIEND_GETS('$10'))
        expect(within(card).getAllByRole('button')).toHaveLength(1)
        expect(within(card).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Share invite' })).not.toBeInTheDocument()
        expect(card).not.toHaveTextContent(/Better with friends|\$\d+\.\d\d/)
        expect(screen.queryByText('Rewards available')).not.toBeInTheDocument()
        expect(screen.queryByText(/^People invited/)).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-season')).toHaveTextContent(/^Navidad seasonFriends must sign up by 7 Jan$/)
        fireEvent.click(headerInfo('How rewards work'))
        expect(screen.getByTestId('rewards-how-it-works')).toHaveTextContent('Friends must sign up by 7 Jan.')
    })

    it('does not promise a joint offer when the season uses a different first target', async () => {
        const card = await renderScreen({
            ...REWARDS_NEW_INVITER,
            season: {
                ...REWARDS_NEW_INVITER.season!,
                steps: [{ spendUsd: 50, inviterRewardUsd: 15 }, ...REWARDS_NEW_INVITER.season!.steps.slice(1)],
            },
        })
        expect(card).not.toHaveTextContent(/When your friend|You get|Your friend gets|\$/)
    })

    it('uses the inviter reward from the API when both rewards have the same target', async () => {
        const card = await renderScreen({
            ...REWARDS_NEW_INVITER,
            season: { ...REWARDS_NEW_INVITER.season!, steps: [{ spendUsd: 100, inviterRewardUsd: 15 }] },
        })
        expect(card).toHaveTextContent(YOU_GET('$15'))
        expect(card).toHaveTextContent(FRIEND_GETS('$10'))
    })

    it('names no inviter and draws no chain for an invited user', async () => {
        mockInvitedBy = 'marce'
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(card).toHaveTextContent(OFFER_TITLE('$100'))
        expect(screen.queryByTestId('rewards-invite-chain')).not.toBeInTheDocument()
        expect(screen.queryByText(/marce/)).not.toBeInTheDocument()
    })

    it('shows the offer for non-uk rest-of-world sharers (e.g. india)', async () => {
        mockCountry = 'IN'
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(card).toHaveTextContent(OFFER_TITLE('$100'))
        expect(card).toHaveTextContent(YOU_GET('$20'))
        expect(screen.getByTestId('rewards-season')).toBeInTheDocument()
    })

    it('says only "share your link" in an excluded country (uk), with no season row', async () => {
        mockCountry = 'GB'
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(within(card).getByText('Share your link so friends can join you on Peanut.')).toBeInTheDocument()
        expect(screen.queryByText(/\$/)).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
    })

    it('keeps the heading when the money switch is off, and never names money', async () => {
        mockOfferLive = false
        const card = await renderScreen(REWARDS_NEW_INVITER)
        const offer = within(card).getByTestId('rewards-offer')
        expect(within(offer).getByText('Invite your friends')).toHaveClass('text-heading-s')
        expect(within(offer).getByText('Share your link so friends can join you on Peanut.')).toBeInTheDocument()
        expect(offer).not.toHaveTextContent('$')
    })

    it('groups older history transactions by individual calendar day rather than collapsing a whole month', async () => {
        const available = REWARDS_EXAMPLE.rewards.find((r) => r.state === 'AVAILABLE')!
        await renderScreen({
            ...REWARDS_EXAMPLE,
            rewards: [
                {
                    ...available,
                    id: 'older-12',
                    earnedAt: '2026-10-12T12:00:00.000Z',
                    unlocksAt: '2026-10-13T12:00:00.000Z',
                },
                {
                    ...available,
                    id: 'older-10',
                    earnedAt: '2026-10-10T12:00:00.000Z',
                    unlocksAt: '2026-10-11T12:00:00.000Z',
                },
            ],
            paybacks: [],
        })
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const sheet = await screen.findByTestId('rewards-history-sheet')
        expect(within(sheet).getByText('October 12, 2026')).toBeInTheDocument()
        expect(within(sheet).getByText('October 10, 2026')).toBeInTheDocument()
    })
})

// a cold open (push, link) loads under the real header, as Rewards does, not behind a full-screen mascot (UX audit l4-f6)
describe('people invited and your circle while rewards load', () => {
    afterEach(() => {
        mockRewardsPending = false
    })

    it.each([
        ['People invited', RewardsFriendsScreen],
        ['Your circle', RewardsCircleScreen],
    ])('%s keeps its header and draws skeleton rows', (title, Screen) => {
        mockRewardsPending = true
        renderWith(REWARDS_EXAMPLE, Screen)
        expect(screen.getByText(title)).toBeInTheDocument()
        expect(screen.getByRole('status')).toHaveTextContent('Loading')
    })
})
