jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import type { RewardsResponse } from '@/services/rewards'
import en from '@/i18n/app/messages/en.json'
import ptBR from '@/i18n/app/messages/pt-BR.json'
import { renderWithIntl } from '@/test-utils/intl'
import {
    REWARDS_EXAMPLE,
    REWARDS_LEGACY,
    REWARDS_NEW_INVITER,
    REWARDS_ONE_IN_REVIEW,
} from '@/features/rewards/v3/__fixtures__/rewards'

const mockGetRewards = jest.fn<Promise<RewardsResponse>, []>()
const mockApiFetch = jest.fn()
let mockFixture: string | null = null
let mockIOS = false
let mockConfigOfferStopped = false
let mockAuth: { user: { user: { userId: string; username: string } } | null; isFetchingUser: boolean } = {
    user: { user: { userId: 'user-1', username: 'mike' } },
    isFetchingUser: false,
}

jest.mock('@/services/rewards', () => ({ getRewards: () => mockGetRewards() }))
jest.mock('@/utils/api-fetch', () => ({
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
    serverFetch: (...args: unknown[]) => mockApiFetch(...args),
}))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => mockFixture }))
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
import { FIXTURES } from '@/dev/fixtures/registry'

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

function renderRoute(data: RewardsResponse) {
    mockGetRewards.mockResolvedValue(data)
    return renderWithIntl(
        <QueryClientProvider client={client()}>
            <RewardsRoute />
        </QueryClientProvider>
    )
}

beforeEach(() => {
    mockFixture = 'rewards-v3-example'
    mockIOS = false
    mockConfigOfferStopped = false
    mockAuth = { user: { user: { userId: 'user-1', username: 'mike' } }, isFetchingUser: false }
    mockGetRewards.mockReset()
    mockApiFetch.mockReset()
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
        expect(within(balance).getByText('Rewards arrive after review.')).toBeInTheDocument()
        expect(screen.getByText('Navidad season')).toBeInTheDocument()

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

    it('shows no v2 pending balance: how it reads is not decided and it is never spendable', async () => {
        renderRoute(REWARDS_EXAMPLE)
        await screen.findByTestId('rewards-balance')
        expect(screen.queryByText(/12\.4/)).not.toBeInTheDocument()
    })

    it('keeps the season block amount-free: name, end date, no step amounts from config', async () => {
        renderRoute(REWARDS_EXAMPLE)
        const season = await screen.findByTestId('rewards-season')
        expect(season.textContent).toContain('Invite until Jan 7.')
        expect(season.textContent).not.toMatch(/\$/)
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
        expect(within(sheet).queryByText('Under review')).not.toBeInTheDocument()
    })

    it('opens the friend sheet for a friend under review too, with the review explained inside it', async () => {
        renderRoute(REWARDS_EXAMPLE)
        fireEvent.click(await screen.findByTestId('rewards-friend-mia'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByText('Active')).toBeInTheDocument()
        expect(within(sheet).getByText('$100–$10k')).toBeInTheDocument()
        expect(within(sheet).getByText('$20')).toBeInTheDocument()
        const review = within(sheet).getByTestId('rewards-friend-under-review')
        expect(within(review).getByText('$20 under review')).toBeInTheDocument()
        expect(review.textContent).toContain('Peanut is reviewing this reward')
        expect(review.textContent).not.toMatch(/day|hour/i)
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

    it('on iOS shows handle, status and the "Under review" badge only: no dollars, band or next step', async () => {
        mockIOS = true
        renderRoute(REWARDS_EXAMPLE)
        await screen.findByTestId('rewards-balance')
        expect(screen.getByText('Network')).toBeInTheDocument()
        expect(screen.getByText('Invite until Jan 7.')).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-sam')).getByText('Active')).toBeInTheDocument()
        expect(within(screen.getByTestId('rewards-friend-mia')).getByText('Under review')).toBeInTheDocument()
        expect(document.body.textContent).not.toMatch(/\$|earned|Next|reward/i)
        expect(screen.queryByTestId('rewards-history')).not.toBeInTheDocument()

        fireEvent.click(screen.getByTestId('rewards-friend-mia'))
        const sheet = await screen.findByTestId('rewards-friend-sheet')
        expect(within(sheet).getByText('Active')).toBeInTheDocument()
        expect(sheet.textContent).not.toMatch(/\$|Spent|Next step|Earned/)
        expect(within(sheet).getByText('Under review')).toBeInTheDocument()
        // app store 3.1.5: ios never ties a reward to an invited friend
        expect(within(sheet).getByText('Peanut is checking this. Nothing to do for now.')).toBeInTheDocument()
        expect(sheet.textContent).not.toMatch(/reward|recompensa/i)
    })

    it('on iOS the load failure names no reward', async () => {
        mockIOS = true
        mockGetRewards.mockRejectedValue(new Error('down'))
        renderWithIntl(
            <QueryClientProvider client={client()}>
                <RewardsRoute />
            </QueryClientProvider>
        )
        expect(await screen.findByText('This page did not load.')).toBeInTheDocument()
        expect(document.body.textContent).not.toMatch(/reward|recompensa/i)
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
})

describe('rewards-v3 fixture views', () => {
    const views = Object.entries(FIXTURES)
        .filter(([name]) => name.startsWith('rewards-v3-'))
        .flatMap(([name, fixture]) => (fixture.views ?? []).map((view) => ({ name, fixture, view })))

    it('exist for the friend sheet, the review in it and the history', () => {
        expect(views.map(({ view }) => view.id)).toEqual([
            'rewards-v3-friend-sheet',
            'rewards-v3-friend-under-review',
            'rewards-v3-history-sheet',
            'rewards-v3-legacy-history-sheet',
        ])
    })

    it.each(views.map((v) => [v.view.id, v] as const))(
        '%s: its clicks, in order, reach its expected element',
        async (_id, { fixture, view }) => {
            renderRoute(fixture.responses!['GET /rewards'] as RewardsResponse)
            for (const testId of view.clickTestIds ?? []) fireEvent.click(await screen.findByTestId(testId))
            await screen.findByTestId(view.expectSelector!.match(/data-testid="([^"]+)"/)![1])
        }
    )
})

describe('season', () => {
    it('still says rewards arrive after review between seasons', async () => {
        renderRoute({ ...REWARDS_EXAMPLE, season: null })
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('Rewards arrive after review.')).toBeInTheDocument()
        expect(screen.queryByTestId('rewards-season')).not.toBeInTheDocument()
    })
})

describe('dates', () => {
    it("prints an expiry in the viewer's time zone and the season end as its calendar date", async () => {
        mockGetRewards.mockResolvedValue({
            ...REWARDS_EXAMPLE,
            balance: {
                ...REWARDS_EXAMPLE.balance,
                nextExpiry: { amountUsd: 20, expiresAt: '2027-03-05T01:00:00.000Z' },
            },
        })
        render(
            <NextIntlClientProvider locale="en" messages={en} timeZone="America/Argentina/Buenos_Aires">
                <QueryClientProvider client={client()}>
                    <RewardsRoute />
                </QueryClientProvider>
            </NextIntlClientProvider>
        )
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText(/\$20 expires on Mar 4\./)).toBeInTheDocument()
        expect(screen.getByTestId('rewards-season').textContent).toContain('Invite until Jan 7.')
    })

    // pt-BR's short month ends in its own period, which must not double the sentence's
    it('ends the pt-BR season line with one period', async () => {
        mockGetRewards.mockResolvedValue(REWARDS_EXAMPLE)
        render(
            <NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="America/Sao_Paulo">
                <QueryClientProvider client={client()}>
                    <RewardsRoute />
                </QueryClientProvider>
            </NextIntlClientProvider>
        )
        const season = await screen.findByTestId('rewards-season')
        expect(within(season).getByText('Convide até 7 de jan.')).toBeInTheDocument()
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

// kush, 4 dec: migrated v2 balances are AVAILABLE Rewards inside the balance with their expiry, never a separate amount
describe('rewards-v3-legacy', () => {
    it('counts both migrated lots inside Available and names their expiry first', async () => {
        renderRoute(REWARDS_LEGACY)
        const balance = await screen.findByTestId('rewards-balance')
        expect(within(balance).getByText('$32.40')).toBeInTheDocument()
        expect(within(balance).getByText('$12.40 expires on Dec 31.')).toBeInTheDocument()
    })

    it('lists the migrated lots in the history like any other available Reward, with their expiry', async () => {
        renderRoute(REWARDS_LEGACY)
        fireEvent.click(await screen.findByTestId('rewards-history'))
        const sheet = await screen.findByTestId('rewards-history-sheet')
        expect(within(sheet).getByText('Invite: sam')).toBeInTheDocument()
        expect(within(sheet).getByText('Available until Mar 9')).toBeInTheDocument()
        expect(within(sheet).getByText('Invite')).toBeInTheDocument()
        expect(within(sheet).getByText('From Peanut')).toBeInTheDocument()
        expect(within(sheet).getAllByText('Available until Dec 31')).toHaveLength(2)
        expect(within(sheet).getByText('$8.40')).toBeInTheDocument()
        expect(within(sheet).getByText('$4')).toBeInTheDocument()
    })

    it('shows no separate pending amount, even when the api still sends one', async () => {
        renderRoute({ ...REWARDS_LEGACY, legacyPendingUsd: 7.77 })
        await screen.findByTestId('rewards-balance')
        expect(document.body.textContent).not.toMatch(/7\.77|pending/i)
    })

    it('on iOS hides every amount and the history', async () => {
        mockIOS = true
        renderRoute(REWARDS_LEGACY)
        await screen.findByTestId('rewards-balance')
        expect(document.body.textContent).not.toMatch(/\$/)
        expect(screen.queryByTestId('rewards-history')).not.toBeInTheDocument()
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
