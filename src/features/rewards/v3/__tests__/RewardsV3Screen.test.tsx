/**
 * the referral v3 rewards screen as kush locked it on 6 dec: one balance card (balance, the first expiry, invite,
 * the season line), the latest three rewards with one badge each, the people invited without money, and the
 * sheets behind a waiting, a refused and a held reward.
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
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'user-a', username: 'alice' }, residence: { declared: { country: mockCountry } } },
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

import { RewardsV3Screen } from '../RewardsV3Screen'

// the money switch is on unless a test turns it off; kill-switches-store.test.ts covers off, missing and failed answers
let mockOfferLive = true
jest.mock('@/features/kill-switches/useKillSwitches', () => ({
    ...jest.requireActual('@/features/kill-switches/useKillSwitches'),
    useReferralOfferLive: () => mockOfferLive,
}))

const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`

async function renderScreen(data: RewardsResponse) {
    mockRewards = data
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    renderWithIntl(
        <QueryClientProvider client={client}>
            <RewardsV3Screen />
        </QueryClientProvider>
    )
    return screen.findByTestId('rewards-balance')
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
    mockOfferLive = true
    mockOpenSupport.mockClear()
})

describe('the balance card', () => {
    it('reads the balance, the first expiry on its own line, invite and the season as one line', async () => {
        const card = await renderScreen(REWARDS_EXAMPLE)
        expect(within(card).getByText('You have')).toBeInTheDocument()
        expect(within(card).getByText('$30')).toBeInTheDocument()
        expect(within(card).getByText('to spend on card or QR.')).toBeInTheDocument()
        expect(within(card).getByTestId('rewards-expiry')).toHaveTextContent(/^\$20 expires on Mar 5\.$/)
        expect(within(card).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
        expect(within(card).getByTestId('rewards-season')).toHaveTextContent(/^Navidad season\. Invite until Jan 7\.$/)
    })

    it('drops the run-on amounts, the review line and the separate season row', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        expect(screen.queryByText(/more on the way/)).not.toBeInTheDocument()
        expect(screen.queryByText(/under review\./)).not.toBeInTheDocument()
        expect(screen.queryByText('Rewards arrive after review.')).not.toBeInTheDocument()
        expect(screen.getAllByText(/Navidad/)).toHaveLength(1)
    })

    it('shows the old balance expiry for a migrated v2 user', async () => {
        await renderScreen(REWARDS_LEGACY)
        expect(screen.getByTestId('rewards-expiry')).toHaveTextContent(/^\$12\.40 expires on Dec 31\.$/)
    })

    it('has no season line once the offer is stopped', async () => {
        await renderScreen({ ...REWARDS_EXAMPLE, offerStopped: true })
        expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-history-preview')).toBeInTheDocument()
    })
})

describe('the history', () => {
    it('shows the three latest rows, waiting ones first: a pending payback, then rewards with one badge each', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const rows = within(screen.getByTestId('rewards-history-preview')).getAllByRole('button')
        expect(rows).toHaveLength(3)
        expect(rows.map((row) => row.textContent)).toEqual([
            'Paying back on a QR paymentPending$2.50',
            'Invite: miaUnder review$20',
            'Invite: miaOn the way$10',
        ])
    })

    it('"See all" opens every reward', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByRole('button', { name: 'See all' }))
        const sheet = screen.getByTestId('rewards-history-sheet')
        // round 6 X1: exactly one row per badge the design lists
        expect(within(sheet).getAllByTestId(/^rewards-history-sheet-row-/)).toHaveLength(5)
        for (const word of ['On the way', 'Under review', 'Available', 'Expired', 'Not approved'])
            expect(within(sheet).getAllByText(word)).toHaveLength(1)
        expect(within(sheet).queryByText('Spent')).not.toBeInTheDocument()
    })

    it('joins the rows into one bordered list in the preview and the sheet: no double border between two rows', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByRole('button', { name: 'See all' }))
        for (const list of [
            screen.getAllByTestId(/^rewards-history-row-/),
            screen.getAllByTestId(/^rewards-history-sheet-row-/),
        ]) {
            // a payback row and a reward row each take the position ListGroup gives them
            expect(list.length).toBeGreaterThan(2)
            expect(list[0]).toHaveClass('rounded-t-sm')
            expect(list[0]).not.toHaveClass('border-t-0')
            for (const row of list.slice(1)) expect(row).toHaveClass('border-t-0')
            expect(list[list.length - 1]).toHaveClass('rounded-b-sm')
        }
    })

    it('reads the old v2 lots as one "Old balance" row, Available, $12.40', async () => {
        await renderScreen(REWARDS_LEGACY)
        const row = screen.getByTestId('rewards-history-row-legacy-stateAvailable')
        expect(row).toHaveTextContent(/^Old balanceAvailable\$12\.40$/)
    })

    it('opens How rewards work from an On the way row, with the wait from the config and the review callout', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId(`rewards-history-row-${id(3)}`))
        const sheet = screen.getByTestId('rewards-how-it-works')
        expect(within(sheet).getAllByRole('listitem')).toHaveLength(4)
        expect(sheet).toHaveTextContent('Peanut checks each reward first. Usually about 1 day.')
        expect(sheet).toHaveTextContent('It lasts 3 months.')
        expect(within(sheet).getByText('Under review')).toBeInTheDocument()
        expect(sheet).toHaveTextContent('This has no set time. Nothing to do for now.')
    })

    it('opens the refusal sheet from a Not approved row, and its button opens support', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByRole('button', { name: 'See all' }))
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

    it('gives an Available or Spent row no tap, because nothing sits behind it', async () => {
        await renderScreen(REWARDS_LEGACY)
        expect(screen.getByTestId('rewards-history-row-legacy-stateAvailable').tagName).not.toBe('BUTTON')
    })
})

describe('people invited', () => {
    it('lists each friend with their activity only: no money, no reward badge', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const friends = screen.getByTestId('rewards-friends')
        expect(within(friends).getByTestId('rewards-friend-mia')).toHaveTextContent(/^miaActive$/)
        expect(friends).not.toHaveTextContent('$')
        expect(friends).not.toHaveTextContent('Under review')
    })

    it('keeps the old invite earnings under the list', async () => {
        await renderScreen(REWARDS_LEGACY)
        expect(screen.getByTestId('rewards-legacy-earned')).toHaveTextContent(
            'Earned from invites before Nov 30: $23.18.'
        )
    })

    it('opens the friend sheet: activity, band, next step and what was earned', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-ben'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('ActivityDormant')
        expect(sheet).toHaveTextContent('Earned$1,050')
        expect(within(sheet).queryByText('On the way')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-under-review')).not.toBeInTheDocument()
    })

    it('shows a locked reward as "$20 reward" with On the way, the word history uses, never as earned (F2)', async () => {
        // no payback, so sam's reward stays among the three rows the history preview shows
        await renderScreen({ ...REWARDS_EXAMPLE, paybacks: [] })
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('ActivityActive')
        expect(sheet).toHaveTextContent('Spent$100 - $10k')
        expect(sheet).toHaveTextContent('Next step$10 at $250 spent')
        expect(sheet).toHaveTextContent('$20 rewardOn the way')
        expect(sheet).not.toHaveTextContent('Earned')
        // the same $20 reads "On the way" in the history preview
        expect(within(screen.getByTestId(`rewards-history-row-${id(2)}`)).getByText('On the way')).toBeInTheDocument()
    })

    it('shows a held reward as "$20 reward" with one Under review badge and the review line', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-mia'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('$20 rewardUnder review')
        expect(within(sheet).getAllByText('Under review')).toHaveLength(1)
        // kush, 6 dec: a held friend keeps both rows, what was earned and what is held
        expect(sheet).toHaveTextContent('Earned$20')
        expect(sheet).toHaveTextContent('$10 rewardOn the way')
        expect(screen.getByTestId('rewards-friend-under-review')).toHaveTextContent(
            'Peanut checks every invite reward. This one needs a closer look by the team. Nothing to do for now.'
        )
    })
})

describe('your circle', () => {
    it('sits on the people invited list once there is a friend', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        expect(screen.getByRole('group', { name: 'Circle of friends' })).toBeInTheDocument()
    })

    it('is not drawn with no friends: a lone centre says nothing', async () => {
        await renderScreen(REWARDS_NEW_INVITER)
        expect(screen.queryByRole('group', { name: 'Circle of friends' })).not.toBeInTheDocument()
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
    it('is only the balance card with the offer, where the offer runs', async () => {
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(within(card).getByText('Get $20 for each friend')).toBeInTheDocument()
        // chip 4816044199: the api decides from the friend's country, so the card says the offer holds in eligible countries
        expect(within(card).getByText('For friends in eligible countries. They get $10 back too.')).toBeInTheDocument()
        expect(screen.queryByText('You have')).not.toBeInTheDocument()
        expect(screen.queryByText('People invited')).not.toBeInTheDocument()
        expect(screen.queryByText('No invites yet')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-history-preview')).not.toBeInTheDocument()
        expect(within(card).getAllByRole('button')).toHaveLength(1)
        expect(screen.queryByRole('button', { name: 'See all' })).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
    })

    it('says only "share your link" in a market with no offer', async () => {
        mockCountry = 'US'
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(within(card).getByText('Share your link so friends can join you on Peanut.')).toBeInTheDocument()
        expect(screen.queryByText(/Get \$/)).not.toBeInTheDocument()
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
