import { render, renderHook, screen } from '@testing-library/react'

const mockReplace = jest.fn()

// the on branch with no fixture running: GET /rewards says this user is on the new rewards screen (R017)
let mockRewards: { data?: { rewardsV3Screen: boolean }; isError: boolean; errorUpdateCount: number }
jest.mock('@/features/rewards/v3/useRewards', () => ({
    useRewards: () => ({ query: mockRewards, noUser: false, retry: jest.fn() }),
}))
// a PostHog read on this path fails the test: the api alone decides
jest.mock('@/hooks/useFeatureFlag', () => ({
    useFeatureFlags: () => {
        throw new Error('the rewards screen must not read a PostHog flag')
    },
}))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => null }))
jest.mock('@/features/rewards/v3/RewardsV3Screen', () => ({
    RewardsV3Screen: () => <div data-testid="rewards-v3-screen" />,
}))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }))

import { useOldRewardsPromise, useRewardsV3ScreenState } from '@/features/rewards/v3/useRewardsV3Screen'
import InvitesRoute from '../invites/page'

beforeEach(() => {
    mockRewards = { data: { rewardsV3Screen: true }, isError: false, errorUpdateCount: 0 }
    mockReplace.mockClear()
})

describe('the api puts the user on the new rewards screen', () => {
    it('shows the new rewards screen with no fixture', () => {
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('on')
        expect(renderHook(() => useOldRewardsPromise()).result.current).toBe(false)
    })

    it('sends /rewards/invites to /rewards, which lists every friend', () => {
        const { container } = render(<InvitesRoute />)
        expect(mockReplace).toHaveBeenCalledWith('/rewards')
        expect(container).toBeEmptyDOMElement()
    })

    it('shows the load failure on /rewards/invites when the read fails, never the old invites page', () => {
        mockRewards = { isError: true, errorUpdateCount: 1 }
        render(<InvitesRoute />)
        // the stub stands for the screen, whose own failed read shows the load failure and retries
        expect(screen.getByTestId('rewards-v3-screen')).toBeInTheDocument()
        expect(mockReplace).not.toHaveBeenCalled()
    })

    it('reads off when the api says so, loading until it answers, and error when the read fails', () => {
        mockRewards = { data: { rewardsV3Screen: false }, isError: false, errorUpdateCount: 0 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('off')
        // the old per-transfer promise shows only now: the api has said this user is on the old rewards
        expect(renderHook(() => useOldRewardsPromise()).result.current).toBe(true)
        mockRewards = { isError: false, errorUpdateCount: 0 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('loading')
        expect(renderHook(() => useOldRewardsPromise()).result.current).toBe(false)
        mockRewards = { isError: true, errorUpdateCount: 1 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('error')
        // the retry after a failure is pending again, and still reads error
        mockRewards = { isError: false, errorUpdateCount: 1 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('error')
        expect(renderHook(() => useOldRewardsPromise()).result.current).toBe(false)
    })
})
