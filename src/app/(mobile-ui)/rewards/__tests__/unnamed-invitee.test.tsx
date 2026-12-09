/**
 * An invitee who never finished signup has no username and no name
 * (TASK-24036). Both screens that list invitees must render that row, without
 * initials and without a profile link, instead of crashing the whole page.
 * getInitialsFromName is the real one: the crash was its `.trim()` on null.
 */
jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'

type QueryResult = { data?: unknown; isPending?: boolean; isLoading?: boolean; isError?: boolean }

const mockQueryResults: Record<string, QueryResult> = {}
const mockPush = jest.fn()

jest.mock('@tanstack/react-query', () => ({
    useQuery: ({ queryKey }: { queryKey: unknown[] }) =>
        mockQueryResults[String(queryKey[0])] ?? {
            data: undefined,
            isPending: false,
            isLoading: false,
            isError: false,
        },
}))

jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('next/image', () => () => null)
jest.mock('posthog-js', () => ({ capture: jest.fn() }))
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({
    useRewardsV3ScreenState: () => 'off',
}))
jest.mock('framer-motion', () => ({ useInView: () => false }))
jest.mock('@/i18n/app/useAppTranslations', () => ({ useAppTranslations: () => (key: string) => key }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1', username: 'alice' } } }),
}))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/hooks/useCountUp', () => ({ useCountUp: (value: number) => value }))
jest.mock('@/services/invites', () => ({ invitesApi: { getInvites: jest.fn() } }))
jest.mock('@/services/points', () => ({
    pointsApi: { getTierInfo: jest.fn(), getUserInvitesGraph: jest.fn(), getCashStatus: jest.fn() },
}))
let mockIOS = false
jest.mock('@/utils/capacitor', () => ({ isIOSNative: () => mockIOS, isCapacitor: () => false }))
jest.mock('@/utils/format.utils', () => ({
    shortenPoints: (n: number) => ({ number: String(n), suffix: '' }),
    formatPoints: (n: number) => String(n),
}))
jest.mock('@/utils/native-routes', () => ({ profileUrl: (u: string) => `/${u}` }))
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
    return function MockCard(p: { children?: React.ReactNode; onClick?: () => void }) {
        return (
            <div data-testid="card" onClick={p.onClick}>
                {p.children}
            </div>
        )
    }
})
jest.mock('@/components/Global/Icons/Icon', () => ({ Icon: () => null }))
jest.mock('@/components/Global/NavHeader', () => () => null)
jest.mock('@/components/Global/NavigationArrow', () => () => null)
jest.mock('@/components/Global/InvitesGraph', () => () => null)
jest.mock('@/components/Global/InviteFriendsModal', () => () => null)
jest.mock('@/components/Points/InviteePointsBadge', () => {
    return function MockInviteePointsBadge(p: { showPoints?: boolean }) {
        return <span data-testid="invitee-points" data-points={String(p.showPoints !== false)} />
    }
})
jest.mock('@/components/TransactionDetails/TransactionAvatarBadge', () => {
    return function MockAvatar(p: { initials: string }) {
        return <span data-testid="initials">{p.initials}</span>
    }
})
jest.mock('@/components/UserHeader', () => ({
    VerifiedUserLabel: (p: { name: string }) => <span data-testid="invitee-name">{p.name}</span>,
}))
jest.mock('@/components/Global/Loading', () => {
    return function MockLoading() {
        return <div data-testid="loading" />
    }
})
jest.mock('@/components/Global/EmptyStates/EmptyState', () => {
    return function MockEmptyState(p: { title?: string }) {
        return <div data-testid={`empty-state-${p.title}`}>{p.title}</div>
    }
})

import RewardsRoute from '../page'
import InvitesRoute from '../invites/page'

const SETTLED = { isPending: false, isLoading: false, isError: false }
const INVITES = {
    invitees: [
        { inviteeId: 'named', username: 'bob', fullName: null, kycVerified: true, contributedPoints: 5 },
        { inviteeId: 'unnamed', username: null, fullName: null, kycVerified: false, contributedPoints: 0 },
    ],
    summary: { totalInvites: 2, verifiedInvites: 1, pendingInvites: 1 },
}

describe.each([
    ['rewards', RewardsRoute],
    ['rewards invites', InvitesRoute],
])('%s screen with an invitee who never finished signup', (_name, Screen) => {
    beforeEach(() => {
        mockPush.mockClear()
        for (const key of Object.keys(mockQueryResults)) delete mockQueryResults[key]
        mockQueryResults.invites = { data: INVITES, ...SETTLED }
        mockQueryResults.tierInfo = {
            data: { success: true, data: { totalPoints: 150, currentTier: 1, nextTierThreshold: 500 } },
            ...SETTLED,
        }
    })

    it('renders both rows and labels the unnamed one as signup pending', () => {
        render(<Screen />)

        expect(screen.getAllByTestId('initials').map((el) => el.textContent)).toEqual(['BO', ''])
        expect(screen.getAllByTestId('invitee-name').map((el) => el.textContent)).toEqual(['bob', 'signupPending'])
    })

    it('opens a profile only for the invitee who has one', () => {
        render(<Screen />)
        const [named, unnamed] = screen.getAllByTestId('initials').map((el) => el.closest('[data-testid="card"]')!)

        fireEvent.click(unnamed)
        expect(mockPush).not.toHaveBeenCalled()

        fireEvent.click(named)
        expect(mockPush).toHaveBeenCalledWith('/bob')
    })
})

// ios shows no money or points earned from invites (app store guideline 3.1.5, review A10)
describe('rewards invites screen summary', () => {
    beforeEach(() => {
        for (const key of Object.keys(mockQueryResults)) delete mockQueryResults[key]
        mockQueryResults.invites = {
            data: { ...INVITES, summary: { ...INVITES.summary, totalLifetimeEarnedUsd: 12 } },
            ...SETTLED,
        }
    })
    afterEach(() => {
        mockIOS = false
    })

    it('shows what friends earned off ios', () => {
        render(<InvitesRoute />)
        expect(screen.getByText('friendsEarnedYou')).toBeInTheDocument()
        expect(screen.getByText(/12\.00/)).toBeInTheDocument()
    })

    it('hides it on ios', () => {
        mockIOS = true
        render(<InvitesRoute />)
        expect(screen.queryByText('friendsEarnedYou')).not.toBeInTheDocument()
        expect(screen.queryByText(/12\.00/)).not.toBeInTheDocument()
        expect(screen.getAllByTestId('invitee-name')).toHaveLength(2)
    })
})

// ios ties no money or points to an invited friend (app store guideline 3.1.5, review A10)
describe.each([
    ['rewards', RewardsRoute],
    ['rewards invites', InvitesRoute],
])('%s screen points beside each invitee', (_name, Screen) => {
    beforeEach(() => {
        for (const key of Object.keys(mockQueryResults)) delete mockQueryResults[key]
        mockQueryResults.invites = { data: INVITES, ...SETTLED }
        mockQueryResults.tierInfo = {
            data: { success: true, data: { totalPoints: 150, currentTier: 1, nextTierThreshold: 500 } },
            ...SETTLED,
        }
    })
    afterEach(() => {
        mockIOS = false
    })

    it('shows them off ios', () => {
        render(<Screen />)
        expect(screen.getAllByTestId('invitee-points')).toHaveLength(2)
    })

    // decision D9: the invites list shows what a friend earned you, never points per friend
    it('the invites list asks its badges for no points', () => {
        render(<InvitesRoute />)
        const badges = screen.getAllByTestId('invitee-points')
        expect(badges).toHaveLength(2)
        for (const badge of badges) expect(badge).toHaveAttribute('data-points', 'false')
    })

    it('hides them on ios and keeps the list', () => {
        mockIOS = true
        render(<Screen />)
        expect(screen.queryByTestId('invitee-points')).not.toBeInTheDocument()
        expect(screen.getAllByTestId('invitee-name')).toHaveLength(2)
    })
})

describe('rewards screen hero', () => {
    beforeEach(() => {
        for (const key of Object.keys(mockQueryResults)) delete mockQueryResults[key]
        mockQueryResults.invites = { data: INVITES, ...SETTLED }
        mockQueryResults.tierInfo = {
            data: { success: true, data: { totalPoints: 150, currentTier: 1, nextTierThreshold: 500 } },
            ...SETTLED,
        }
        mockQueryResults.cashStatus = {
            data: { success: true, data: { lifetimeEarned: 10, rewards: { pendingUsd: 7, lifetimeEarnedUsd: 10 } } },
            ...SETTLED,
        }
    })
    afterEach(() => {
        mockIOS = false
    })

    it('shows the pending dollars off ios', () => {
        render(<RewardsRoute />)
        expect(screen.getByText('pendingCallout')).toBeInTheDocument()
        expect(screen.getByText(/7\.00/)).toBeInTheDocument()
        expect(screen.getByText('inviteNow')).toBeInTheDocument()
    })

    it('hides the pending dollars and the earnings explainer on ios, keeps the invite action', () => {
        mockIOS = true
        render(<RewardsRoute />)
        expect(screen.queryByText('youHave')).not.toBeInTheDocument()
        expect(screen.queryByText('pendingCallout')).not.toBeInTheDocument()
        expect(screen.queryByText(/7\.00/)).not.toBeInTheDocument()
        expect(screen.queryByText('noPendingRewards')).not.toBeInTheDocument()
        expect(screen.queryByText(/howItWorks/)).not.toBeInTheDocument()
        expect(screen.getByText('inviteNow')).toBeInTheDocument()
    })
})
