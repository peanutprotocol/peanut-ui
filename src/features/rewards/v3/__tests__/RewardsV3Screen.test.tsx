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
jest.mock('@/services/rewards', () => ({ getRewards: () => Promise.resolve(mockRewards) }))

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
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ openSupportWithMessage: mockOpenSupport }),
}))
jest.mock('@/utils/native-platform', () => ({
    ...jest.requireActual('@/utils/native-platform'),
    useNativePlatform: () => ({ isIOSNative: mockIOS }),
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }))
jest.mock('next/dynamic', () => () => () => null)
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

/** people invited, from the rewards screen's header: the circle and every friend */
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
    mockIOS = false
    mockOfferLive = true
    mockOpenSupport.mockClear()
})

describe('the balance card', () => {
    it('reads the amount first, then the text, the first expiry on its own line and invite; the history is under the card', async () => {
        const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
        const amount = within(card).getByText('$30.00')
        const text = within(card).getByText('To spend on card or QR')
        // konrad's review, 8 dec: the amount leads the card
        expect(amount.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        // part of the balance expires first, so the line names the amount
        expect(within(card).getByTestId('rewards-expiry')).toHaveTextContent(/^\$20.00 expires 4 Mar$/)
        expect(within(card).getByRole('button', { name: 'Invite friends' })).toBeInTheDocument()
        expect(within(card).queryByRole('button', { name: 'History' })).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$113\.18$/)
    })

    it('opens How rewards work from the link under Invite friends', async () => {
        const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
        const link = within(card).getByTestId('rewards-how-it-works-link')
        const invite = within(card).getByRole('button', { name: 'Invite friends' })
        expect(invite.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        // 24px under the primary button: mt-2 on top of the card's 16px gap
        expect(link).toHaveClass('mt-2')
        fireEvent.click(link)
        expect(screen.getByTestId('rewards-how-it-works')).toBeInTheDocument()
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

    it('seats santa on the active balance card during the christmas window and adds top padding', async () => {
        const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
        expect(screen.getByTestId('seated-santa-edge')).toBeInTheDocument()
        expect(card).toHaveClass('pt-16')
    })

    it('omits seated santa on the active balance card outside the christmas window', async () => {
        jest.setSystemTime(new Date('2027-01-10T12:00:00.000Z'))
        try {
            const card = await renderScreen(REWARDS_SCREEN_DEFAULT)
            expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
            expect(card).not.toHaveClass('pt-16')
        } finally {
            jest.setSystemTime(new Date('2026-12-15T12:00:00.000Z'))
        }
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
            .filter((row) => !/Paid back|Paying back/.test(row.textContent!))
            .reduce((sum, row) => sum + cents(row.textContent), 0)

    it('before the cutover the money not claimed yet is the headline, with cents and no expiry', async () => {
        const card = await renderScreen(REWARDS_CUTOVER_MOST_UNCLAIMED.before)
        expect(within(card).getByText('$265.97')).toBeInTheDocument()
        expect(within(card).getByText('To spend on card or QR')).toBeInTheDocument()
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

    it.each([
        ['a refused reward counts only what was paid back from it', REWARDS_ALL_STATES],
        ['paybacks stay out of the sum', REWARDS_EXAMPLE],
    ])('the history adds up to earned so far: %s', async (_what, data) => {
        await renderScreen(data)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        expect(historyCents()).toBe(Math.round(data.earnedSoFarUsd * 100))
    })

    it('a refused reward shows what was paid back from it, and the history still adds up', async () => {
        await renderScreen(REWARDS_FORFEITED_PART_SPENT)
        expect(screen.getByTestId('rewards-earned')).toHaveTextContent(/^Earned so far\$12.00$/)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const row = screen.getByTestId(`rewards-history-sheet-row-${REWARDS_FORFEITED_PART_SPENT.rewards[0].id}`)
        expect(row).toHaveTextContent(/ana.*\$12.00$/)
        expect(row).not.toHaveTextContent('$20.00')
        expect(historyCents()).toBe(1200)
    })

    it('a refused reward with nothing paid back still shows, as $0.00, and the history still adds up', async () => {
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
        expect(row).toHaveTextContent(/Not approved\$0\.00$/)
        expect(historyCents()).toBe(7000)
        // the sheet still names the whole reward the review took back
        fireEvent.click(row)
        expect(within(screen.getByTestId('rewards-not-approved')).getByText('$20.00 not approved')).toBeInTheDocument()
    })

    it('a user with money and nobody invited gets the balance card, not the offer card', async () => {
        const card = await renderScreen(REWARDS_CUTOVER_AIRDROP_ONLY.before)
        expect(within(card).getByText('$10.00')).toBeInTheDocument()
        expect(within(card).queryByTestId('rewards-offer')).not.toBeInTheDocument()
        expect(screen.queryByText('Better with friends')).not.toBeInTheDocument()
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
    it('is a row under the balance card that opens the season sheet', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const row = screen.getByTestId('rewards-season')
        expect(row).toHaveTextContent(/^Navidad seasonInvite until 7 Jan$/)
        fireEvent.click(row)
        const sheet = screen.getByTestId('rewards-season-sheet')
        expect(sheet).toHaveTextContent('Invite friends until 7 Jan.')
        // every step GET /rewards sends, the first in full and each later one as "+"
        expect(
            within(sheet)
                .getAllByText(/ spent$/)
                .map((label) => label.closest('.ds-data-row')?.textContent)
        ).toEqual(['$100.00 spent$20.00', '$250.00 spent+$10.00'])
        expect(sheet).toHaveTextContent('Your friend gets $10.00 back on their first $100.')
        expect(sheet).toHaveTextContent('Their spend counts until 6 Feb.')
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
        ).toEqual(['$100.00 spent$20.00', '$250.00 spent+$10.00', '$500.00 spent+$15.00'])
        expect(sheet).toHaveTextContent('Their spend counts until 1 Mar.')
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
    it('the earned row opens every reward', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const sheet = screen.getByTestId('rewards-history-sheet')
        // round 6 X1: exactly one row per badge the design lists
        expect(within(sheet).getAllByTestId(/^rewards-history-sheet-row-/)).toHaveLength(5)
        for (const word of ['On the way', 'Pending', 'Available', 'Expired', 'Not approved'])
            expect(within(sheet).getAllByText(word)).toHaveLength(1)
        expect(within(sheet).queryByText('Spent')).not.toBeInTheDocument()
    })

    it('lists waiting rows first in one bordered list: a pending payback, then rewards with one badge each', async () => {
        // no old balance waits to move, so the last row is a record with no badge
        await renderScreen({ ...REWARDS_EXAMPLE, legacyPendingUsd: 0 })
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const list = screen.getAllByTestId(/^rewards-history-sheet-row-/)
        expect(list.slice(0, 3).map((row) => row.textContent)).toEqual([
            'Paying back on a QR paymentPending$2.50',
            'Invite: miaPending$20.00',
            'Invite: miaOn the way$10.00',
        ])
        expect(list[0]).toHaveClass('rounded-t-sm')
        for (const row of list.slice(1)) expect(row).toHaveClass('border-t-0')
        // what was earned before closes the list
        const last = screen.getByTestId('rewards-history-earned-last-season')
        expect(last).toHaveClass('border-t-0', 'rounded-b-sm')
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
        expect(list[1].querySelector('.invisible')).not.toBeInTheDocument()
        // its tap opens the breakdown
        expect(last).toHaveAttribute('role', 'button')
    })

    it('prints the last day to spend a reward under its amount, only while it can be spent', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        const text = (n: number) => screen.getByTestId(`rewards-history-sheet-row-${id(n)}`).textContent
        expect(text(5)).toBe('Invite: benAvailable$20.00Expires 4 Mar')
        // expired, waiting and refused rows name no date
        expect(text(11)).toBe('Invite: benExpired$10.00')
        expect(text(3)).toBe('Invite: samOn the way$20.00')
        expect(text(12)).toBe('Invite: tomNot approved$5.00')
    })

    it('reads "Partly spent" on a reward with some of it spent and the rest still usable', async () => {
        const data = {
            ...REWARDS_ALL_STATES,
            rewards: REWARDS_ALL_STATES.rewards.map((reward) =>
                reward.state === 'AVAILABLE' ? { ...reward, spentUsd: 5 } : reward
            ),
        }
        await renderScreen(data)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        // the amount stays what was earned, not what is left
        expect(screen.getByTestId(`rewards-history-sheet-row-${id(5)}`)).toHaveTextContent(
            /^Invite: benPartly spent\$20\.00Expires 4 Mar$/
        )
        expect(within(screen.getByTestId('rewards-history-sheet')).queryByText('Available')).not.toBeInTheDocument()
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

    it('opens How rewards work from an On the way row, with the wait from the config and the Pending callout', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        fireEvent.click(screen.getByTestId(`rewards-history-sheet-row-${id(3)}`))
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
        const sheet = screen.getByTestId('rewards-how-it-works')
        expect(within(sheet).getAllByRole('listitem')).toHaveLength(4)
        expect(sheet).toHaveTextContent('Peanut checks each reward. About 1 day.')
        expect(sheet).toHaveTextContent('Spend it on card or QR within 3 months.')
        expect(within(sheet).getByText('Pending')).toBeInTheDocument()
        expect(sheet).toHaveTextContent('No set time, nothing to do.')
    })

    it('opens the refusal sheet from a Not approved row, and its button opens support', async () => {
        await renderScreen(REWARDS_ALL_STATES)
        fireEvent.click(screen.getByTestId('rewards-earned'))
        fireEvent.click(screen.getByTestId(`rewards-history-sheet-row-${id(12)}`))
        expect(screen.queryByTestId('rewards-history-sheet')).not.toBeInTheDocument()
        const sheet = screen.getByTestId('rewards-not-approved')
        // $5.00 of the $20.00 was paid back before the refusal, so the review took back $15.00
        expect(within(sheet).getByText('$15.00 not approved')).toBeInTheDocument()
        expect(sheet).toHaveTextContent('This reward did not pass review. Support can say why.')
        fireEvent.click(within(sheet).getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport).toHaveBeenCalledTimes(1)
        expect(screen.queryByTestId('rewards-not-approved')).not.toBeInTheDocument()
    })
})

describe('people invited', () => {
    it('lists each friend with their next step, or that every step is done, and never a reward badge', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        const friends = screen.getByTestId('rewards-friends')
        expect(within(friends).getByTestId('rewards-friend-sam')).toHaveTextContent(
            /^samNext: \$250.00 spent → \+\$10.00$/
        )
        expect(within(friends).getByTestId('rewards-friend-tom')).toHaveTextContent(
            /^tomNext: \$100.00 spent → \+\$20.00$/
        )
        expect(friends).not.toHaveTextContent('Pending')
        // the home lists the first 3; the header line opens every friend
        expect(within(friends).queryByTestId('rewards-friend-ben')).not.toBeInTheDocument()
        const header = screen.getByTestId('rewards-friends-header')
        expect(header).toHaveAttribute('href', '/rewards/friends')
        // the home activity header: the title, then a chevron, and no "See all"
        expect(header).toHaveTextContent(/^People invited$/)
        expect(within(header).getByRole('heading', { name: 'People invited' })).toHaveClass('text-heading-card')
        expect(header.lastElementChild).toHaveClass('size-10')
        // the 40px line takes taps on 44px: 2px more above and below, with no change to how it looks
        expect(header).toHaveClass('relative', 'after:absolute', 'after:inset-x-0', 'after:-inset-y-0.5')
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
        expect(screen.getByTestId('rewards-friend-sheet').textContent).not.toMatch(/Next|\+\$10.00/)
    })

    it('keeps the friends in the order the api sends them', async () => {
        const [sam, mia, tom, ben] = REWARDS_EXAMPLE.friends
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [ben, tom, sam, mia] })
        const rows = within(screen.getByTestId('rewards-friends')).getAllByRole('button')
        expect(rows.map((row) => row.getAttribute('data-testid'))).toEqual([
            'rewards-friend-ben',
            'rewards-friend-tom',
            'rewards-friend-sam',
        ])
    })

    it('links the header to People invited for a single friend too', async () => {
        await renderScreen({ ...REWARDS_EXAMPLE, friends: [REWARDS_EXAMPLE.friends[0]] })
        expect(screen.getByTestId('rewards-friends-header')).toBeInTheDocument()
    })

    // R058: the api marks a friend who finished every step; a friend the offer cannot pay has no step and no mark
    it('names no step for a friend the offer cannot pay: their activity, never "All steps done"', async () => {
        const [sam, mia, tom] = REWARDS_EXAMPLE.friends
        await renderFriends({ ...REWARDS_EXAMPLE, friends: [sam, mia, { ...tom, nextStep: null }] })
        expect(screen.getByTestId('rewards-friend-tom')).toHaveTextContent(/^tomSigned up$/)
        expect(screen.getByTestId('rewards-friends').textContent).not.toMatch(/All steps done/)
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

    it('opens the friend sheet: the spend band and what was earned, and no next step once every step is done', async () => {
        await renderFriends(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-ben'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).not.toHaveTextContent('Activity')
        expect(sheet).toHaveTextContent(/^benSpent \$10,000 or moreYou earned \$1,050.00 from ben this season$/)
        // the friend row and the earned line are two bordered cards, 16px apart
        expect(sheet).toHaveClass('gap-4')
        expect(within(sheet).getByTestId('rewards-friend-earned').parentElement).toHaveClass('border')
        expect(within(sheet).queryByText('On the way')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-next-step')).not.toBeInTheDocument()
        expect(screen.queryByTestId('rewards-friend-under-review')).not.toBeInTheDocument()
    })

    // TASK-23131: the profile lookup hides a deactivated account, so its link would say "unknown"
    it('a friend whose account is closed keeps the earned amount, and the row says so and opens nothing', async () => {
        await renderFriends({
            ...REWARDS_EXAMPLE,
            friends: REWARDS_EXAMPLE.friends.map((f) => (f.handle === 'ben' ? { ...f, profileAvailable: false } : f)),
        })
        fireEvent.click(screen.getByTestId('rewards-friend-ben'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent(/^benThis account is closedYou earned \$1,050.00 from ben this season$/)
        expect(within(sheet).queryByRole('button', { name: /ben/ })).not.toBeInTheDocument()
        fireEvent.click(within(sheet).getByTestId('rewards-friend-profile'))
        expect(screen.getByTestId('rewards-friend-sheet')).toBeInTheDocument()
    })

    // the api keeps ACTIVE for 30 days after the last spend, also when the account is closed in between
    it.each([
        [true, 1],
        [false, 0],
    ])('an ACTIVE friend with profileAvailable %s has %i active dots on the sheet', async (profileAvailable, dots) => {
        await renderFriends({
            ...REWARDS_EXAMPLE,
            friends: REWARDS_EXAMPLE.friends.map((f) => (f.handle === 'sam' ? { ...f, profileAvailable } : f)),
        })
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).queryAllByRole('img', { name: 'Active' })).toHaveLength(dots)
    })

    it('shows the name and spend band beside the avatar, the next step with its bar first, then a locked reward as "$20.00 reward" with On the way', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(within(sheet).getByTestId('rewards-friend-profile')).toHaveTextContent(/^samSpent \$100 or more$/)
        expect(sheet).toHaveTextContent('$20.00 rewardOn the way')
        expect(within(sheet).queryByTestId('rewards-friend-earned')).not.toBeInTheDocument()
        const next = screen.getByTestId('rewards-friend-next-step')
        expect(next).toHaveTextContent(/^Next: \$250.00 spent\+\$10.00$/)
        expect(next.parentElement?.firstElementChild).toBe(next)
    })

    it('shows a held reward as "$20.00 reward" with one Pending badge and the review line', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-mia'))
        const sheet = screen.getByTestId('rewards-friend-sheet')
        expect(sheet).toHaveTextContent('$20.00 rewardPending')
        expect(within(sheet).getAllByText('Pending')).toHaveLength(1)
        // kush, 6 dec: a held friend keeps both rows, what was earned and what is held
        // mia has a next step, so what was earned is the "Earned" row next to it, as on main
        expect(sheet).toHaveTextContent('Earned$20.00')
        expect(sheet).not.toHaveTextContent('this season')
        expect(sheet).toHaveTextContent('$10.00 rewardOn the way')
        expect(screen.getByTestId('rewards-friend-under-review')).toHaveTextContent(
            'This reward needs a closer look. Nothing to do for now.'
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
        expect(screen.getByTestId('rewards-friend-sam')).toHaveTextContent(/^samNext: \$250.00 spent → \+\$10.00$/)
    })

    it('the friend sheet has no Activity or Invited row (Konrad, 8 Dec)', async () => {
        await renderScreen(REWARDS_EXAMPLE)
        fireEvent.click(screen.getByTestId('rewards-friend-sam'))
        expect(screen.getByTestId('rewards-friend-sheet')).not.toHaveTextContent(/Activity|Invited/)
    })
})

describe('empty', () => {
    it('is the offer card where the offer runs: "Better with friends", the season row and How rewards work', async () => {
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(within(card).getByText('Better with friends')).toBeInTheDocument()
        expect(within(card).getByText('Give $10.00 back, get $20.00 this Navidad.')).toBeInTheDocument()
        expect(within(card).queryByTestId('rewards-invite-chain')).not.toBeInTheDocument()
        expect(within(card).getAllByRole('button')).toHaveLength(1)
        expect(screen.queryByText('To spend on card or QR')).not.toBeInTheDocument()
        expect(screen.queryByText('People invited')).not.toBeInTheDocument()
        expect(screen.getByTestId('rewards-season')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'How rewards work' }))
        expect(screen.getByTestId('rewards-how-it-works')).toBeInTheDocument()
    })

    it('names the inviter and draws the chain to the next friend for an invited user', async () => {
        mockInvitedBy = 'marce'
        const card = await renderScreen(REWARDS_NEW_INVITER)
        expect(
            within(card).getByText('marce invited you. Give $10.00 back, get $20.00 this Navidad.')
        ).toBeInTheDocument()
        expect(within(card).getByTestId('rewards-invite-chain')).toHaveTextContent(/^marceyouyour friend$/)
    })

    it('says only "share your link" in a market with no offer, with no season row', async () => {
        mockCountry = 'IN'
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
