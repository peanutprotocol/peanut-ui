import { render, renderHook } from '@testing-library/react'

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
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }))

import { useRewardsV3Screen, useRewardsV3ScreenState } from '@/features/rewards/v3/useRewardsV3Screen'
import InvitesRoute from '../invites/page'

beforeEach(() => {
    mockRewards = { data: { rewardsV3Screen: true }, isError: false, errorUpdateCount: 0 }
    mockReplace.mockClear()
})

describe('the api puts the user on the new rewards screen', () => {
    it('shows the new rewards screen with no fixture', () => {
        expect(renderHook(() => useRewardsV3Screen()).result.current).toBe(true)
    })

    it('sends /rewards/invites to /rewards, which lists every friend', () => {
        const { container } = render(<InvitesRoute />)
        expect(mockReplace).toHaveBeenCalledWith('/rewards')
        expect(container).toBeEmptyDOMElement()
    })

    it('reads off when the api says so, loading until it answers, and error when the read fails', () => {
        mockRewards = { data: { rewardsV3Screen: false }, isError: false, errorUpdateCount: 0 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('off')
        mockRewards = { isError: false, errorUpdateCount: 0 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('loading')
        expect(renderHook(() => useRewardsV3Screen()).result.current).toBe(false)
        mockRewards = { isError: true, errorUpdateCount: 1 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('error')
        // the retry after a failure is pending again, and still reads error
        mockRewards = { isError: false, errorUpdateCount: 1 }
        expect(renderHook(() => useRewardsV3ScreenState()).result.current).toBe('error')
        expect(renderHook(() => useRewardsV3Screen()).result.current).toBe(false)
    })
})
