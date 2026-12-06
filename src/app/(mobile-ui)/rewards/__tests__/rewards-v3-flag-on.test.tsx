import { render, renderHook } from '@testing-library/react'

const mockReplace = jest.fn()

// the flag-on branch, without any fixture running
jest.mock('@/constants/referral-v3.consts', () => ({
    ...jest.requireActual('@/constants/referral-v3.consts'),
    REFERRAL_V3_REWARDS_SCREEN: true,
}))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => null }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }))

import { useRewardsV3Screen } from '@/features/rewards/v3/useRewardsV3Screen'
import InvitesRoute from '../invites/page'

describe('REFERRAL_V3_REWARDS_SCREEN on', () => {
    it('shows the new rewards screen with no fixture', () => {
        expect(renderHook(() => useRewardsV3Screen()).result.current).toBe(true)
    })

    it('sends /rewards/invites to /rewards, which lists every friend', () => {
        const { container } = render(<InvitesRoute />)
        expect(mockReplace).toHaveBeenCalledWith('/rewards')
        expect(container).toBeEmptyDOMElement()
    })
})
