import { render, renderHook } from '@testing-library/react'

const mockReplace = jest.fn()

// a PostHog read on this path fails the test: the api alone decides
jest.mock('@/hooks/useFeatureFlag', () => ({
    useFeatureFlags: () => {
        throw new Error('the rewards screen must not read a PostHog flag')
    },
}))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => null }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }))

import { useRewardsV3ScreenFrom } from '@/features/rewards/v3/useRewardsV3Screen'
import InvitesRoute from '../invites/page'

beforeEach(() => {
    mockReplace.mockClear()
})

describe('rewards v3 routes and api flag reader', () => {
    it('reads rewardsV3Screen from the api response without PostHog', () => {
        expect(renderHook(() => useRewardsV3ScreenFrom({ rewardsV3Screen: true })).result.current).toBe(true)
        expect(renderHook(() => useRewardsV3ScreenFrom({ rewardsV3Screen: false })).result.current).toBe(false)
        expect(renderHook(() => useRewardsV3ScreenFrom(undefined)).result.current).toBe(false)
    })

    it('redirects /rewards/invites to /rewards', () => {
        const { container } = render(<InvitesRoute />)
        expect(mockReplace).toHaveBeenCalledWith('/rewards')
        expect(container).toBeEmptyDOMElement()
    })
})
