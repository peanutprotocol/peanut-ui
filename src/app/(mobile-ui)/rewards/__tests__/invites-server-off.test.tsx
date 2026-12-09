import { render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

const mockReplace = jest.fn()

// the off branch, without any fixture running: GET /rewards keeps this user on the rewards screen of before
jest.mock('@/features/rewards/v3/useRewards', () => ({
    useRewards: () => ({
        query: { data: { rewardsV3Screen: false }, isError: false, errorUpdateCount: 0 },
        noUser: false,
    }),
}))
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

describe('the api keeps the user on the rewards screen of before', () => {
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
