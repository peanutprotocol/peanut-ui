import { render, renderHook } from '@testing-library/react'

const mockReplace = jest.fn()

// the flag-on branch: PostHog answers rewards-v3-screen on, without any fixture running
jest.mock('@/hooks/useFeatureFlag', () => ({
    useFeatureFlags: () => (key: string) => key === 'rewards-v3-screen',
}))
jest.mock('@/utils/featureFlag.utils', () => ({ areFeatureFlagsLoaded: () => true }))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => null }))
jest.mock('@/components/Global/Loading', () => ({ __esModule: true, default: () => null }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }))

import { useRewardsV3Screen } from '@/features/rewards/v3/useRewardsV3Screen'
import InvitesRoute from '../invites/page'

describe('the rewards-v3-screen flag on', () => {
    it('shows the new rewards screen with no fixture', () => {
        expect(renderHook(() => useRewardsV3Screen()).result.current).toBe(true)
    })

    it('sends /rewards/invites to /rewards, which lists every friend', () => {
        const { container } = render(<InvitesRoute />)
        expect(mockReplace).toHaveBeenCalledWith('/rewards')
        expect(container).toBeEmptyDOMElement()
    })
})
