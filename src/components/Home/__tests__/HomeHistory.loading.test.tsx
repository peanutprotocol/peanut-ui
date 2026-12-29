/**
 * Home Activity while history loads (UX audit l4-f3, l4-f4): the loaded header sits above the skeleton rows, so
 * nothing drops when data lands, and a pre-activation user, who usually has no activity, sees no placeholder rows.
 */
import React from 'react'
import { screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl as render } from '@/test-utils/intl'
import HomeHistory from '../HomeHistory'

const mockLoading = { data: undefined, isLoading: true, isError: false, error: null }
const mockNoRows: unknown[] = []
const mockNoLiveEntries: unknown[] = []
const mockInteractions = {}
const mockAuth = {
    user: {
        user: { userId: 'user-1', username: 'me', isActivated: true, badges: [] },
        identityVerification: { status: 'not_started' },
    },
    fetchUser: jest.fn(),
}

jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => mockLoading }))
jest.mock('@/features/home/useVerificationActivityRows', () => ({ useVerificationActivityRows: () => mockNoRows }))
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
jest.mock('@/hooks/useWebSocket', () => ({ useWebSocket: () => ({ historyEntries: mockNoLiveEntries }) }))
jest.mock('@/hooks/useUserInteractions', () => ({ useUserInteractions: () => ({ interactions: mockInteractions }) }))
jest.mock('@/hooks/wallet/useWallet', () => ({ useWallet: () => ({ fetchBalance: jest.fn() }) }))
jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => ({
        isTransactionSelected: () => false,
        openTransactionDetails: jest.fn(),
        closeTransactionDetails: jest.fn(),
    }),
}))

const renderHome = (props: React.ComponentProps<typeof HomeHistory> = {}) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <HomeHistory {...props} />
        </QueryClientProvider>
    )

describe('Home Activity while history loads', () => {
    it('shows the loaded header, a link to the full history, above 5 skeleton rows', () => {
        renderHome()
        const link = screen.getByRole('link', { name: 'Activity' })
        expect(link).toHaveAttribute('href', '/history')
        // the header and the rows share the loaded 12px gap
        const header = link.parentElement
        expect(header?.parentElement).toHaveClass('space-y-3')
        expect(header?.parentElement).toBe(screen.getByRole('status').parentElement)
        expect(screen.getByRole('status').children).toHaveLength(1 + 5)
    })

    it('draws nothing for a user whose empty activity is hidden', () => {
        const { container } = renderHome({ hideEmptyState: true })
        expect(container).toBeEmptyDOMElement()
    })
})
