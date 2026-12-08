/**
 * the referral v3 rewards screen after Konrad's review (TASK-25297): the balance card (balance, the first expiry,
 * invite, a link to the history), the season row and its sheet, the people invited with each one's next step,
 * and the sheets behind a waiting, a refused and a held reward. a new user where the offer runs gets the offer card.
 */
import type { ReactNode } from 'react'
import { fireEvent, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl } from '@/test-utils/intl'
import type { RewardsResponse } from '@/services/rewards'
import { REWARDS_ALL_STATES, REWARDS_EXAMPLE, REWARDS_LEGACY, REWARDS_NEW_INVITER } from '../__fixtures__/rewards'

let mockRewards: RewardsResponse
jest.mock('@/services/rewards', () => ({ getRewards: () => Promise.resolve(mockRewards) }))

let mockCountry = 'AR'
let mockInvitedBy: string | null = null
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
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ openSupportWithMessage: mockOpenSupport }),
}))
jest.mock('@/utils/native-platform', () => ({
    ...jest.requireActual('@/utils/native-platform'),
    useNativePlatform: () => ({ isIOSNative: false }),
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }))
jest.mock('next/dynamic', () => () => () => null)
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
// the header's maintenance banner reads app-wide attention state that this screen does not own
jest.mock('@/features/attention/AttentionBanner', () => ({ AttentionBanner: () => null }))
// the drawer's own chrome is vaul's; here an open drawer is plain dom so the test reads its content
jest.mock('@/components/Global/Drawer', () => ({
    Drawer: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
    DrawerContent: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}))

import { RewardsFriendsScreen } from '../RewardsFriendsScreen'
import { RewardsV3Screen } from '../RewardsV3Screen'

// the money switch is on unless a test turns it off; kill-switches-store.test.ts covers off, missing and failed answers
let mockOfferLive = true
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => mockOfferLive,
}))

const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`

function renderWith(data: RewardsResponse, Screen: () => ReactNode) {
    mockRewards = data
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithIntl(
        <QueryClientProvider client={client}>
            <Screen />
        </QueryClientProvider>
    )
}

async function renderScreen(data: RewardsResponse) {
    renderWith(data, RewardsV3Screen)
    return screen.findByTestId('rewards-balance')
}

/** people invited, from See all: the circle and every friend */
async function renderFriends(data: RewardsResponse) {
    renderWith(data, RewardsFriendsScreen)
    return screen.findByTestId('rewards-friends')
}

beforeAll(() => {
    // inside the season's offer window (30 nov 2026 to 7 jan 2027); only Date is faked, react-query keeps its timers
    jest.useFakeTimers({
        now: new Date('2026-12-15T12:00:00.000Z'),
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
    mockOfferLive = true
    mockOpenSupport.mockClear()
})

describe('the balance card', () => {
    it('reads the balance, the first expiry on its own line, invite and the link to the history', async () => {
        const card = await renderScreen(REWARDS_EXAMPLE)
        expect(within(card).getByText('You have')).toBeInTheDocument()
        expect(within(card).getByText('$30')).toBeInTheDocument()
        expect(within(card).getByText('to spend on card or QR payments.')).toBeInTheDocument()
        expect(within(card).getByTestId('rewards-expiry')).toHaveTextContent(/^\$20 expires on Mar 5\.$/)
        expect(within(card).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
        expect(within(card).getByRole('button', { name: 'See rewards history' })).toBeInTheDocument()
    })

    it('drops the history list, the old invite earnings and the season line from the screen', async () => {
        await renderScreen(REWARDS_LEGACY)
        expect(screen.queryByTestId('rewards-history-preview')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-legacy-earned')).not.toBeInTheDocument()
        expect(screen.queryByText(/Earned from invites/)).not.toBeInTheDocument()
    })

    it('shows the old balance expiry for a migrated v2 user', async () => {
        await renderScreen(REWARDS_LEGACY)
        expect(screen.getByTestId('rewards-expiry')).toHaveTextContent(/^\$12\.40 expires on Dec 31\.$/)
    })
})

describe('the season', () => {
    it('is a row under the balance card that opens the season sheet', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const row = screen.getByTestId('rewards-season')
        expect(row).toHaveTextContent(/^Navidad seasonInvite until Jan 7$/)
        fireEvent.click(row)
        const sheet = screen.getByTestId('rewards-season-sheet')
        expect(sheet).toHaveTextContent('Invite friends until Jan 7.')
        // every step GET /rewards sends, the first in full and each later one as "+"
        expect(
            within(sheet)
                .getAllByText(/ spent$/)
                .map((label) => label.closest('.ds-data-row')?.textContent)
        ).toEqual(['$100 spent$20', '$250 spent+$10'])
        expect(sheet).toHaveTextContent('Your friend gets $10 back on their first $100.')
        expect(sheet).toHaveTextContent('Their spend counts until Feb 6.')
        expect(sheet).toHaveTextContent('Rewards unlock after 1 day and expire 3 months later.')
    })

    it('lists the steps and the spend cutoff GET /rewards sends, not a copy in the app', async () => {
        const season = {
            ...REWARDS_EXAMPLE.season!,
            spendEndDate: '2027-03-01',
            steps: [...REWARDS_EXAMPLE.season!.steps, { spendUsd: 500, inviterRewardUsd: 15 }],
        }
        await renderScreen({ ...REWARDS_EXAMPLE, season })
        fireEvent.click(screen.getByTestId('rewards-season'))
        const sheet = screen.getByTestId('rewards-season-sheet')
        expect(
            within(sheet)
                .getAllByText(/ spent$/)
                .map((label) => label.closest('.ds-data-row')?.textContent)
        ).toEqual(['$100 spent$20', '$250 spent+$10', '$500 spent+$15'])
        expect(sheet).toHaveTextContent('Their spend counts until Mar 1.')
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
    it('"See rewards history" opens every reward', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByRole('button', { name: 'See rewards history' }))
        const sheet = screen.getByTestId('rewards-history-sheet')
        // round 6 X1: exactly one row per badge the design lists
        expect(within(sheet).getAllByTestId(/^rewards-history-sheet-row-/)).toHaveLength(5)
        for (const word of ['On the way', 'Pending', 'Available', 'Expired', 'Not approved'])
            expect(within(sheet).getAllByText(word)).toHaveLength(1)
        expect(within(sheet).queryByText('Spent')).not.toBeInTheDocument()
    })

    it('lists waiting rows first in one bordered list: a pending payback, then rewards with one badge each', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByRole('button', { name: 'See rewards history' }))
        const list = screen.getAllByTestId(/^rewards-history-sheet-row-/)
        expect(list.slice(0, 3).map((row) => row.textContent)).toEqual([
            'Paying back on a QR paymentPending$2.50',
            'Invite: miaPending$20',
            'Invite: miaOn the way$10',
        ])
        expect(list[0]).toHaveClass('rounded-t-sm')
        for (const row of list.slice(1)) expect(row).toHaveClass('border-t-0')
        expect(list[list.length - 1]).toHaveClass('rounded-b-sm')
    })

    it('reads the old v2 lots as one "Old balance" row, Available, $12.40, with no tap', async () => {
        await renderScreen(REWARDS_LEGACY)
        fireEvent.click(screen.getByRole('button', { name: 'See rewards history' }))
        const row = screen.getByTestId('rewards-history-sheet-row-legacy-stateAvailable')
        expect(row).toHaveTextContent(/^Old balanceAvailable\$12\.40$/)
        expect(row.tagName).not.toBe('BUTTON')
    })

    it('opens How rewards work from an On the way row, with the wait from the config and the Pending callout', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByRole('button', { name: 'See rewards history' }))
        fireEvent.click(screen.getByTestId(`rewards-history-sheet-row-${id(3)}`))
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
        const sheet = screen.getByTestId('rewards-how-it-works')
        expect(within(sheet).getAllByRole('listitem')).toHaveLength(4)
        expect(sheet).toHaveTextContent('Peanut checks each reward first. Usually about 1 day.')
        expect(sheet).toHaveTextContent('It lasts 3 months.')
        expect(within(sheet).getByText('Pending')).toBeInTheDocument()
        expect(sheet).toHaveTextContent('This has no set time. Nothing to do for now.')
    })

    it('opens the refusal sheet from a Not approved row, and its button opens support', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByRole('button', { name: 'See rewards history' }))
        fireEvent.click(screen.getByTestId(`rewards-history-sheet-row-${id(12)}`))
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
        const sheet = screen.getByTestId('rewards-not-approved')
        expect(within(sheet).getByText('$20 not approved')).toBeInTheDocument()
        expect(sheet).toHaveTextContent(
            "This reward did not pass Peanut's review, so it is not in the balance. Support can say why."
        )
        fireEvent.click(within(sheet).getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('rewards-not-approved')).not.toBeInTheDocument()
    })
})

describe('people invited', () => {
    it('lists each friend with their next step, or that every step is done, and never a reward badge', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const friends = screen.getByTestId('rewards-friends')
        expect(within(friends).getByTestId('rewards-friend-sam')).toHaveTextContent(/^samNext: \$250 spent → \+\$10$/)
        expect(within(friends).getByTestId('rewards-friend-tom')).toHaveTextContent(/^tomNext: \$100 spent → \+\$20$/)
        expect(friends).not.toHaveTextContent('Pending')
        // the home lists the newest 3; See all opens every friend
        expect(within(friends).queryByTestId('rewards-friend-ben')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-friends-see-all')).toHaveAttribute('href', '/rewards/friends')
    })

    it('shows See all for a single friend too', async () => {
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [REWARDS_EXAMPLE.friends[0]] })
        expect(screen.getByTestId('rewards-friends-see-all')).toBeInTheDocument()
    })

    it('reads "All steps done" for a friend with no step left, on People invited', async () => {
        await renderFriends(REWARDS_EXAMPLE)
        expect(screen.getByTestId('rewards-friend-ben')).toHaveTextContent(/^benAll steps done$/)
    })

    it('draws the ring toward the next step and the green dot on an active friend', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const sam = screen.getByTestId('rewards-friend-sam')
        expect(within(sam).getByTestId('friend-progress-ring')).toBeInTheDocument()
        expect(within(sam).getByRole('img', { name: 'Active' })).toBeInTheDocument()
        // tom has spent nothing toward his step and is not active: neither mark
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

    it('opens the friend sheet: activity and what was earned, and no next step once every step is done', async () => {
        await renderFriends(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-ben'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('ActivityDormant')
        expect(sheet).toHaveTextContent('Earned$1,050')
        expect(within(sheet).queryByText('On the way')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-next-step')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-under-review')).not.toBeInTheDocument()
    })

    it('shows a locked reward as "$20 reward" with On the way, and the next step with its bar last (F2)', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('ActivityActive')
        expect(sheet).toHaveTextContent('Spent$100 - $10k')
        expect(sheet).toHaveTextContent('$20 rewardOn the way')
        expect(sheet).not.toHaveTextContent('Earned')
        const next = screen.getByTestId('rewards-friend-next-step')
        expect(next).toHaveTextContent(/^Next: \$250 spent\+\$10$/)
        expect(next.parentElement?.lastElementChild).toBe(next)
    })

    it('shows a held reward as "$20 reward" with one Pending badge and the review line', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-mia'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('$20 rewardPending')
        expect(within(sheet).getAllByText('Pending')).toHaveLength(1)
        // kush, 6 dec: a held friend keeps both rows, what was earned and what is held
        expect(sheet).toHaveTextContent('Earned$20')
        expect(sheet).toHaveTextContent('$10 rewardOn the way')
        expect(screen.getByTestId('rewards-friend-under-review')).toHaveTextContent(
            'Peanut checks every invite reward. This one needs a closer look by the team. Nothing to do for now.'
        )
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
        expect(screen.getByTestId('rewards-friend-sam')).toHaveTextContent(/^samNext: \$250 spent → \+\$10$/)
    })

    it('the friend sheet says how many people the friend invited, as a count only', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        expect(screen.getByTestId('rewards-friend-sheet')).toHaveTextContent('Invited2 people')
    })

    it('has no invited row for a friend who invited nobody', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-tom'))
        expect(screen.getByTestId('rewards-friend-sheet')).not.toHaveTextContent('Invited')
    })
})

describe('empty', () => {
    it('is the offer card where the offer runs: "Better with friends", the season row and How rewards work', async () => {
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(within(card).getByText('Better with friends')).toBeInTheDocument()
        expect(within(card).getByText('Give $10 back, get $20 this Navidad.')).toBeInTheDocument()
        expect(within(card).queryByTestId('rewards-invite-chain')).not.toBeInTheDocument()
        expect(within(card).getAllByRole('button')).toHaveLength(1)
        expect(screen.queryByText('You have')).not.toBeInTheDocument()
        expect(screen.queryByText('People invited')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-season')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'How rewards work' }))
        expect(screen.getByTestId('rewards-how-it-works')).toBeInTheDocument()
    })

    it('names the inviter and draws the chain to the next friend for an invited user', async () => {
        mockInvitedBy = 'marce'
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(within(card).getByText('marce invited you. Give $10 back, get $20 this Navidad.')).toBeInTheDocument()
        expect(within(card).getByTestId('rewards-invite-chain')).toHaveTextContent(/^marceyouyour friend$/)
    })

    it('says only "share your link" in a market with no offer, with no season row', async () => {
        mockCountry = 'US'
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
})
