jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import React from 'react'
import { render, screen } from '@testing-library/react'

type QueryResult = { data?: unknown; isPending?: boolean; isLoading?: boolean; isError?: boolean; error?: unknown }

const mockQueryResults: Record<string, QueryResult> = {}

jest.mock('@tanstack/react-query', () => ({
    useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
        mockQueryResults[String(queryKey[0])] ?? {
            data: undefined,
            isPending: false,
            isLoading: false,
            isError: false,
        },
}))

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('next/image', () => () => null)
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({
    useRewardsV3ScreenState: () => 'off',
    useRewardsV3Screen: () => false,
}))
jest.mock('framer-motion', () => ({ useInView: () => false }))
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1', username: 'alice' } } }),
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/services/invites', () => ({ invitesApi: { getInvites: jest.fn() } }))
jest.mock('@/services/points', () => ({
    pointsApi: { getUserInvitesGraph: jest.fn(), getCashStatus: jest.fn() },
}))
jest.mock('@/utils/capacitor', () => ({ isIOSNative: () => false }))
jest.mock('@/utils/native-routes', () => ({ profileUrl: (u: string) => `/${u}` }))
jest.mock('@/utils/general.utils', () => ({ getInitialsFromName: () => 'A' }))
jest.mock('@/components/Global/Card/card.utils', () => ({ getCardPosition: () => 'solo' }))
jest.mock('@/components/0_Bruddle/PageContainer', () => {
    return function MockPageContainer(p: { children?: React.ReactNode }) {
        return <div>{p.children}</div>
    }
})
jest.mock('@/components/0_Bruddle/Button', () => ({
    Button: (p: { children?: React.ReactNode }) => <button>{p.children}</button>,
}))
jest.mock('@/components/Global/Card', () => {
    return function MockCard(p: { children?: React.ReactNode }) {
        return <div>{p.children}</div>
    }
})
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/NavHeader', () => {
    return function MockNavHeader(p: { title?: string }) {
        return <h1>{p.title}</h1>
    }
})
jest.mock('@/components/Global/NavigationArrow', () => () => null)
jest.mock('@/components/Global/InvitesGraph', () => () => null)
jest.mock('@/components/Global/InviteFriendsModal', () => () => null)
jest.mock('@/components/Points/InviteePointsBadge', () => () => null)
jest.mock('@/components/TransactionDetails/TransactionAvatarBadge', () => () => null)
jest.mock('@/components/UserHeader', () => ({ VerifiedUserLabel: () => null }))
jest.mock('@/components/Global/Loading', () => {
    return function MockLoading() {
        return <div data-testid="loading" />
    }
})
// key the stub on the title so a test can name the empty state it means
jest.mock('@/components/Global/EmptyStates/EmptyState', () => {
    return function MockEmptyState(p: { title?: string }) {
        return <div data-testid={`empty-state-${p.title}`}>{p.title}</div>
    }
})

import RewardsPage from '../page'

const IN_FLIGHT = { data: undefined, isPending: true, isLoading: true, isError: false }

// TASK-25730: points and tier live on /badges, so the legacy screen (v3 flag off) no longer waits on them
describe('legacy RewardsPage', () => {
    beforeEach(() => {
        for (const key of Object.keys(mockQueryResults)) delete mockQueryResults[key]
        mockQueryResults.invites = { data: { invitees: [] }, isPending: false, isLoading: false, isError: false }
    })

    it('is titled Rewards and shows no points total or tier', () => {
        const { container } = render(<RewardsPage />)

        expect(screen.getByRole('heading')).toHaveTextContent('invitesTitle')
        expect(screen.getByText('inviteNow')).toBeInTheDocument()
        expect(container).not.toHaveTextContent('pointsLabel')
        expect(container).not.toHaveTextContent('pointsToNextTier')
        expect(screen.queryByTestId('loading')).not.toBeInTheDocument()
    })

    it('renders the hero while the invite list is still in flight', () => {
        mockQueryResults.invites = IN_FLIGHT

        render(<RewardsPage />)

        expect(screen.getByText('inviteNow')).toBeInTheDocument()
        expect(screen.queryByTestId('loading')).not.toBeInTheDocument()
    })

    it('shows the invite list failure', () => {
        mockQueryResults.invites = { data: undefined, isPending: false, isLoading: false, isError: true }

        render(<RewardsPage />)

        expect(screen.getByTestId('empty-state-loadInvitesFailed')).toBeInTheDocument()
    })
})
