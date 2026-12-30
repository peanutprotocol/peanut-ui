import React from 'react'
import { render, screen } from '@testing-library/react'

const mockTransactionCard = jest.fn()

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('next-intl', () => ({
    useTranslations: () => (key: string) => key,
    useFormatter: () => ({ dateTime: () => 'date' }),
}))
jest.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ setQueryData: jest.fn(), invalidateQueries: jest.fn() }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'user-1', username: 'alice', badges: [] }, accounts: [] },
        fetchUser: jest.fn(),
    }),
}))
jest.mock('@/hooks/useCardInfo', () => ({ useCardInfo: () => ({ cardInfo: undefined }) }))
jest.mock('@/hooks/useRainCardOverview', () => ({ useRainCardOverview: () => ({ overview: undefined }) }))
jest.mock('@/hooks/useWebSocket', () => ({ useWebSocket: jest.fn() }))
// the verification rows read the deposit accounts through react-query, which this file stubs
const mockNoVerificationRows: unknown[] = []
jest.mock('@/features/home/useVerificationActivityRows', () => ({
    useVerificationActivityRows: () => mockNoVerificationRows,
}))
jest.mock('@/hooks/useInfiniteScroll', () => ({ useInfiniteScroll: () => ({ loaderRef: { current: null } }) }))
jest.mock('@/hooks/useTransactionDetailsDrawer', () => ({
    useTransactionDetailsDrawer: () => ({
        selectedTxId: null,
        isTransactionSelected: () => false,
        openTransactionDetails: jest.fn(),
        closeTransactionDetails: jest.fn(),
    }),
}))

// two date groups: two entries today, two on one fixed past day
const nowMs = Date.now()
const mockEntries = [
    { uuid: 'tx-1', timestamp: new Date(nowMs - 1000).toISOString(), type: 'SEND' },
    { uuid: 'tx-2', timestamp: new Date(nowMs - 2000).toISOString(), type: 'SEND' },
    { uuid: 'tx-3', timestamp: '2024-01-05T12:01:00Z', type: 'SEND' },
    { uuid: 'tx-4', timestamp: '2024-01-05T12:00:00Z', type: 'SEND' },
]
let mockPages = [{ entries: mockEntries }]
let mockPendingId: string | undefined
jest.mock('@/hooks/useTransactionHistory', () => ({
    useTransactionHistory: () => ({
        data: { pages: mockPages },
        hasNextPage: false,
        fetchNextPage: jest.fn(),
        isFetchingNextPage: false,
        isLoading: false,
        isError: false,
        error: null,
    }),
}))
jest.mock('@/utils/general.utils', () => ({ getUserPreferences: () => undefined }))
jest.mock('@/utils/kyc-grouping.utils', () => ({ buildKycHistoryEntry: () => null }))
jest.mock('@/utils/history.utils', () => ({
    completeHistoryEntry: jest.fn(),
    dedupeHistoryEntriesByUuid: (entries: unknown[]) => entries,
}))
jest.mock('@/components/Kyc/KycStatusItem', () => ({ KycStatusItem: () => null, isKycStatusItem: () => false }))
jest.mock('@/components/Badges/BadgeStatusItem', () => ({ BadgeStatusItem: () => null }))
jest.mock('@/components/Badges/badge.types', () => ({ isBadgeHistoryItem: () => false }))
jest.mock('@/components/Global/NavHeader', () => () => null)
jest.mock('@/components/Global/Loading', () => () => null)
jest.mock('@/components/Global/EmptyStates/EmptyState', () => () => null)
jest.mock('@/components/Global/EmptyStates/NoDataEmptyState', () => () => null)
jest.mock('@/components/TransactionDetails/transactionTransformer', () => ({
    mapTransactionDataForDrawer: ({ uuid }: { uuid: string }) => ({
        transactionCardType: 'send',
        transactionDetails: {
            id: uuid,
            userName: 'bob',
            amount: '12.5',
            status: uuid === mockPendingId ? 'pending' : 'completed',
            initials: 'B',
        },
    }),
}))
jest.mock('@/components/TransactionDetails/TransactionCard', () => {
    function MockTransactionCard(props: { position?: string; arriving: boolean; transaction: { id: string } }) {
        mockTransactionCard(props)
        return (
            <div data-testid="txn-card" data-arriving={props.arriving}>
                {props.transaction.id}
            </div>
        )
    }
    return MockTransactionCard
})

import HistoryPage from '../page'

describe('HistoryPage cards', () => {
    beforeEach(() => {
        mockTransactionCard.mockClear()
        mockPages = [{ entries: mockEntries }]
        mockPendingId = undefined
    })

    it('closes each group with last and reopens the next with first at the boundary', () => {
        render(<HistoryPage />)
        const positions = mockTransactionCard.mock.calls.map(([props]) => props.position)
        expect(positions).toEqual(['top', 'bottom', 'top', 'bottom'])
    })

    it('marks a new settled entry and ignores the initial list and older pages', () => {
        mockPages = [{ entries: mockEntries.slice(0, 2) }]
        const page = render(<HistoryPage />)
        const arrivals = () =>
            screen
                .getAllByTestId('txn-card')
                .filter((node) => node.dataset.arriving === 'true')
                .map((node) => node.textContent)
        expect(arrivals()).toEqual([])
        mockPages = [...mockPages, { entries: mockEntries.slice(2) }]
        page.rerender(<HistoryPage />)
        expect(arrivals()).toEqual([])
        const deposit = { ...mockEntries[0], uuid: 'deposit', timestamp: new Date(nowMs).toISOString() }
        mockPages = [{ entries: [deposit, ...mockPages[0].entries] }, mockPages[1]]
        page.rerender(<HistoryPage />)
        expect(arrivals()).toEqual(['deposit'])
    })

    it('waits for a pending payment in the first page to settle, including below the Home preview', () => {
        mockPages = [
            {
                entries: Array.from({ length: 8 }, (_, i) => ({
                    ...mockEntries[0],
                    uuid: 'transfer-' + i,
                    timestamp: new Date(nowMs - i * 1000).toISOString(),
                })),
            },
        ]
        mockPendingId = 'transfer-6'
        const page = render(<HistoryPage />)
        expect(screen.getByText('transfer-6')).toHaveAttribute('data-arriving', 'false')
        mockPendingId = undefined
        page.rerender(<HistoryPage />)
        expect(screen.getByText('transfer-6')).toHaveAttribute('data-arriving', 'true')
    })
})
