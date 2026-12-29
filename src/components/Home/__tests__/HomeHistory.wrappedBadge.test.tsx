/**
 * A Wrapped 2026 badge is named after the title that Wrapped reveals, and the gift sits on this same screen.
 * So Home Activity leaves the badge out. The full Activity page still lists it.
 */
import React from 'react'
import { screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl as render } from '@/test-utils/intl'
import HomeHistory from '../HomeHistory'

const mockHistory = { data: { entries: [] }, isLoading: false, isError: false, error: null }
const mockNoRows: unknown[] = []
const mockInteractions = {}
const badge = (code: string, name: string) => ({ code, name, earnedAt: '2026-12-30T12:00:00.000Z', isVisible: true })
const mockAuth = {
    user: {
        user: {
            userId: 'user-1',
            username: 'me',
            isActivated: true,
            badges: [badge('WRAPPED_2026_QR', 'Wrapped 2026: QR cowboy'), badge('SHHHHH', 'Shhh')],
        },
        identityVerification: { status: 'not_started' },
    },
    fetchUser: jest.fn(),
}

jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => mockHistory }))
jest.mock('@/features/home/useVerificationActivityRows', () => ({ useVerificationActivityRows: () => mockNoRows }))
jest.mock('@/context/authContext', () => ({ useAuth: () => mockAuth }))
jest.mock('@/hooks/useWebSocket', () => ({ useWebSocket: () => ({ historyEntries: mockNoRows }) }))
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
jest.mock('@/components/Badges/BadgeStatusItem', () => ({
    BadgeStatusItem: ({ entry }: { entry: { name: string } }) => <div data-testid="badge">{entry.name}</div>,
}))

it('Home Activity lists a new badge, but not the Wrapped one', async () => {
    render(
        <QueryClientProvider client={new QueryClient()}>
            <HomeHistory />
        </QueryClientProvider>
    )
    expect((await screen.findAllByTestId('badge')).map((row) => row.textContent)).toEqual(['Shhh'])
})
