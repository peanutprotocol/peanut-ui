import { render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'

const mockReplace = jest.fn()

// the flag-off branch (the shipped default), without any fixture running
jest.mock('@/constants/referral-v3.consts', () => ({
    ...jest.requireActual('@/constants/referral-v3.consts'),
    REFERRAL_V3_REWARDS_SCREEN: false,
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

describe('REFERRAL_V3_REWARDS_SCREEN off', () => {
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
