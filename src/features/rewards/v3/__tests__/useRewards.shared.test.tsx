/**
 * Home, the invite card, the invite modal and the perk receipt all read GET /rewards. they share one query
 * key and one freshness window, so together they cost one request (Kush, 9 dec 2026).
 */
import type { ReactNode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'

const mockGetRewards = jest.fn(async () => ({ rewardsV3Screen: false }))
jest.mock('@/services/rewards', () => ({ getRewards: () => mockGetRewards() }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-a' } }, isFetchingUser: false, fetchUser: jest.fn() }),
}))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => null }))

import { rewardsQueryOptions, useRewards } from '../useRewards'
import { useOldRewardsPromise, useRewardsV3ScreenState } from '../useRewardsV3Screen'

// Home's read, as journeyState makes it
const Home = () => {
    const { data } = useQuery({ ...rewardsQueryOptions('user-a'), enabled: true, retry: 1 })
    return <p data-testid="home">{data ? 'answered' : 'waiting'}</p>
}
// the read the invite card, the invite modal and the perk receipt make
const Copy = ({ id }: { id: string }) => <p data-testid={id}>{useOldRewardsPromise() ? 'old' : 'neutral'}</p>

const renderIn = (client: QueryClient, ui: ReactNode) =>
    render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)

beforeEach(() => mockGetRewards.mockClear())

test('Home and the copy readers mounted together make one request, and stay neutral until it answers', async () => {
    const client = new QueryClient()
    renderIn(
        client,
        <>
            <Home />
            <Copy id="card" />
            <Copy id="modal" />
        </>
    )
    expect(screen.getByTestId('card')).toHaveTextContent('neutral')
    await waitFor(() => expect(screen.getByTestId('home')).toHaveTextContent('answered'))
    expect(screen.getByTestId('card')).toHaveTextContent('old')
    expect(screen.getByTestId('modal')).toHaveTextContent('old')
    expect(mockGetRewards).toHaveBeenCalledTimes(1)
})

test('a reader mounted after Home, inside the 5 min window, reads the cache', async () => {
    const client = new QueryClient()
    const { unmount } = renderIn(client, <Home />)
    await waitFor(() => expect(screen.getByTestId('home')).toHaveTextContent('answered'))
    unmount()
    renderIn(client, <Copy id="receipt" />)
    expect(screen.getByTestId('receipt')).toHaveTextContent('old')
    expect(mockGetRewards).toHaveBeenCalledTimes(1)
})

// a rewards route: its gate, and under it the screen, which reads the same query
const Screen = () => <p data-testid="screen">{useRewards().query.data ? 'painted' : 'empty'}</p>
const RewardsRoute = () => (
    <>
        <p data-testid="gate">{useRewardsV3ScreenState()}</p>
        <Screen />
    </>
)

test('Home reuses the answer for 5 minutes; a rewards route paints it, then reads the api again, once', async () => {
    const client = new QueryClient()
    renderIn(client, <Home />).unmount()
    await waitFor(() => expect(mockGetRewards).toHaveBeenCalledTimes(1))
    const now = Date.now()
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 4 * 60_000)
    try {
        const home = renderIn(client, <Home />)
        expect(screen.getByTestId('home')).toHaveTextContent('answered')
        home.unmount()
        expect(mockGetRewards).toHaveBeenCalledTimes(1)

        // the same 4 minutes later a rewards route does not trust the cache: a balance may have moved since
        renderIn(client, <RewardsRoute />)
        expect(screen.getByTestId('gate')).toHaveTextContent('off')
        expect(screen.getByTestId('screen')).toHaveTextContent('painted')
        await waitFor(() => expect(mockGetRewards).toHaveBeenCalledTimes(2))
        await waitFor(() => expect(client.isFetching()).toBe(0))
        expect(mockGetRewards).toHaveBeenCalledTimes(2)
    } finally {
        clock.mockRestore()
    }
})
