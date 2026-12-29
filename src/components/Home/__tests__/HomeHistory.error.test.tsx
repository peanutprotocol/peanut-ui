/**
 * Home Activity when history fails to load (Release 175, item 3): the card says what happened and offers
 * Try again, and a failed refresh never leaves the saved (persisted) rows on screen.
 */
import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl as render } from '@/test-utils/intl'
import type { HistoryEntry } from '@/hooks/useTransactionHistory'
import HomeHistory from '../HomeHistory'

const mockRefetch = jest.fn()
let mockHistory: {
    data: { entries: HistoryEntry[] } | undefined
    isLoading: false
    isError: true
    error: Error
    refetch: () => void
}
const mockNoRows: unknown[] = []
const mockNoLiveEntries: HistoryEntry[] = []
const mockInteractions = {}
const mockAuth = {
    user: {
        user: { userId: 'user-1', username: 'me', isActivated: true, badges: [] },
        identityVerification: { status: 'not_started' },
    },
    fetchUser: jest.fn(),
}

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => mockHistory }))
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
jest.mock('@/components/TransactionDetails/transactionTransformer', () => ({
    mapTransactionDataForDrawer: (entry: { uuid: string }) => ({
        transactionDetails: { id: entry.uuid, userName: entry.uuid, amount: 1 },
        transactionCardType: 'send',
    }),
}))
jest.mock('@/components/TransactionDetails/TransactionCard', () => ({
    __esModule: true,
    default: () => <div data-testid="activity" />,
}))

const savedPayment = {
    uuid: 'saved',
    timestamp: '2026-12-28T12:00:00.000Z',
    type: 'DIRECT_SEND',
    userRole: 'SENDER',
    recipientAccount: { userId: 'user-2' },
    status: 'COMPLETED',
    amount: '1.06',
    extraData: {},
} as unknown as HistoryEntry

const renderHome = () =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <HomeHistory />
        </QueryClientProvider>
    )

beforeEach(() => mockRefetch.mockClear())

describe('Home Activity that cannot load', () => {
    it('replaces the saved rows with the error card after a failed refresh', () => {
        mockHistory = {
            data: { entries: [savedPayment] },
            isLoading: false,
            isError: true,
            error: new Error('500'),
            refetch: mockRefetch,
        }
        renderHome()

        expect(screen.queryByTestId('activity')).toBeNull()
        expect(screen.getByText('Couldn’t load activity')).toBeInTheDocument()
        expect(screen.getByText('Try again in a moment.')).toBeInTheDocument()
    })

    it('Try again asks for the history again', () => {
        mockHistory = {
            data: undefined,
            isLoading: false,
            isError: true,
            error: new Error('500'),
            refetch: mockRefetch,
        }
        renderHome()

        fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
        expect(mockRefetch).toHaveBeenCalledTimes(1)
    })

    it('the network version keeps its text and gets the same Try again', () => {
        const timeout = Object.assign(new Error('timeout'), { name: 'ConnectionTimeoutError' })
        mockHistory = { data: undefined, isLoading: false, isError: true, error: timeout, refetch: mockRefetch }
        renderHome()

        expect(screen.getByText("Couldn't load activity")).toBeInTheDocument()
        expect(screen.getByText('Check your connection and try again.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
})
