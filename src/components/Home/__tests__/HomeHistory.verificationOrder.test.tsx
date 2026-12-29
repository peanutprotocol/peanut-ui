/**
 * Home Activity after onboarding (TASK-25133 smoke, Aleks 30 Nov 2026): a verification row sits at its
 * own time among the payments, as the ID check's row does on production. A newer payment shows above
 * it; nothing pins it to the top.
 */
import React from 'react'
import { screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderWithIntl as render } from '@/test-utils/intl'
import type { HistoryEntry } from '@/hooks/useTransactionHistory'
import type { ActivityStatusRow } from '@/features/home/homeVerification'
import { HomeMotion } from '@/components/Global/AppShell/motion'
import HomeHistory from '../HomeHistory'

let mockHistory: { data: { entries: HistoryEntry[] }; isLoading: false; isError: false; error: null }
let mockRows: ActivityStatusRow[] = []
const mockNoLiveEntries: HistoryEntry[] = []
const mockInteractions = {}
// no ID check row here: its own placement is production's and is not under test
const mockAuth = {
    user: {
        user: { userId: 'user-1', username: 'me', isActivated: true, badges: [] },
        identityVerification: { status: 'not_started' },
    },
    fetchUser: jest.fn(),
}

jest.mock('@/hooks/useTransactionHistory', () => ({ useTransactionHistory: () => mockHistory }))
jest.mock('@/features/home/useVerificationActivityRows', () => ({ useVerificationActivityRows: () => mockRows }))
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
    mapTransactionDataForDrawer: (entry: HistoryEntry) => ({
        transactionDetails: { id: entry.uuid, userName: entry.uuid, amount: 1, status: entry.status?.toLowerCase() },
        transactionCardType: 'send',
    }),
}))
jest.mock('@/components/TransactionDetails/TransactionCard', () => ({
    __esModule: true,
    default: ({ transaction, arriving }: { transaction: { id: string }; arriving?: boolean }) => (
        <div data-testid="activity" data-arriving={arriving}>
            {transaction.id}
        </div>
    ),
}))
jest.mock('@/features/home/components/VerificationActivityRow', () => ({
    VerificationActivityRow: ({ row }: { row: ActivityStatusRow }) => (
        <div data-testid="activity">{row.kind === 'card' ? 'card' : row.account.currency}</div>
    ),
}))

const payment = (uuid: string, timestamp: string) =>
    ({
        uuid,
        timestamp,
        type: 'DIRECT_SEND',
        userRole: 'SENDER',
        recipientAccount: { userId: 'user-2' },
        status: 'COMPLETED',
        amount: '1.06',
        extraData: {},
    }) as unknown as HistoryEntry

const BRL_REFUSED = { kind: 'account', account: { currency: 'BRL', transfer: true }, word: 'not_approved' } as const
const CARD_REFUSED = { kind: 'card', word: 'not_approved' } as const

async function activityOrder(entries: HistoryEntry[], rows: ActivityStatusRow[]): Promise<string[]> {
    mockHistory = { data: { entries }, isLoading: false, isError: false, error: null }
    mockRows = rows
    render(
        <QueryClientProvider client={new QueryClient()}>
            <HomeHistory />
        </QueryClientProvider>
    )
    await waitFor(() => expect(screen.getAllByTestId('activity')).toHaveLength(entries.length + rows.length))
    return screen.getAllByTestId('activity').map((row) => row.textContent ?? '')
}

describe('a verification row in Home Activity', () => {
    it('a payment newer than the row shows above it', async () => {
        const order = await activityOrder(
            [payment('payment', '2026-11-30T12:00:00.000Z')],
            [{ ...BRL_REFUSED, since: '2026-11-29T10:00:00.000Z' }]
        )
        expect(order).toEqual(['payment', 'BRL'])
    })

    it('a row newer than the payment shows above it', async () => {
        const order = await activityOrder(
            [payment('payment', '2026-11-30T12:00:00.000Z')],
            [{ ...BRL_REFUSED, since: '2026-11-30T13:00:00.000Z' }]
        )
        expect(order).toEqual(['BRL', 'payment'])
    })

    it('a row the API sends without a time never sits above newer activity', async () => {
        const order = await activityOrder([payment('payment', '2026-11-30T12:00:00.000Z')], [BRL_REFUSED, CARD_REFUSED])
        expect(order).toEqual(['payment', 'BRL', 'card'])
    })
})

it('highlights only a newly settled payment even when a more recent one is first', async () => {
    const newer = payment('newer', '2026-11-30T13:00:00.000Z')
    const older = payment('older', '2026-11-30T12:00:00.000Z')
    const client = new QueryClient()
    const memory = {}
    mockRows = []
    const feed = (entry: HistoryEntry) => {
        mockHistory = { data: { entries: [newer, entry] }, isLoading: false, isError: false, error: null }
        return (
            <QueryClientProvider client={client}>
                <HomeMotion.Provider value={memory}>
                    <HomeHistory />
                </HomeMotion.Provider>
            </QueryClientProvider>
        )
    }
    const home = render(feed({ ...older, status: 'PENDING' }))
    await waitFor(() => expect(screen.getAllByTestId('activity')).toHaveLength(2))
    expect(screen.getByText('older')).toHaveAttribute('data-arriving', 'false')
    home.rerender(feed(older))
    await waitFor(() => expect(screen.getByText('older')).toHaveAttribute('data-arriving', 'true'))
    expect(screen.getByText('newer')).toHaveAttribute('data-arriving', 'false')
})
