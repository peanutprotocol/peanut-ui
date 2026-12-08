import { render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

const mockReplace = jest.fn()

// the flag-off branch (the default while PostHog has not answered), without any fixture running
let mockFlagsLoaded = true
jest.mock('@/hooks/useFeatureFlag', () => ({ useFeatureFlags: () => () => false }))
jest.mock('@/utils/featureFlag.utils', () => ({ areFeatureFlagsLoaded: () => mockFlagsLoaded }))
jest.mock('@/dev/fixtures/active', () => ({ peekActiveFixture: () => null }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), replace: mockReplace }) }))
// the page itself is covered by unnamed-invitee.test.tsx; here only whether the route keeps it
jest.mock(
    '@/components/Global/Loading',
    () =>
        function Loading() {
            return <div data-testid="invites-page-loading" />
        }
)
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: undefined }) }))
jest.mock('@tanstack/react-query', () => ({
    useQuery: () => ({ data: undefined, isLoading: true, isError: false, error: null }),
}))

import InvitesRoute from '../invites/page'

describe('the rewards-v3-screen flag off', () => {
    it('keeps today’s invites page at /rewards/invites', () => {
        render(
            <IntlWrapper>
                <InvitesRoute />
            </IntlWrapper>
        )
        expect(mockReplace).not.toHaveBeenCalled()
        expect(screen.getByTestId('invites-page-loading')).toBeInTheDocument()
    })
})
