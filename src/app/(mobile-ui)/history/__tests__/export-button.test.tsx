import React from 'react'
import { render, screen } from '@testing-library/react'

jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))
jest.mock('next-intl', () => ({
    useTranslations: (ns: string) => (key: string) => `${ns}.${key}`,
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

const mockPayment = { uuid: 'tx-1', timestamp: '2024-01-05T12:00:00Z', type: 'SEND' }
const mockKycRow = { uuid: 'kyc-1', timestamp: '2024-01-01T12:00:00Z', isKyc: true }
let mockEntries: unknown[] = []
let mockKycEntry: unknown = null
jest.mock('@/hooks/useTransactionHistory', () => ({
    useTransactionHistory: () => ({
        data: { pages: [{ entries: mockEntries }] },
        hasNextPage: false,
        fetchNextPage: jest.fn(),
        isFetchingNextPage: false,
        isLoading: false,
        isError: false,
        error: null,
    }),
}))
jest.mock('@/utils/general.utils', () => ({ getUserPreferences: () => undefined }))
jest.mock('@/utils/kyc-grouping.utils', () => ({ buildKycHistoryEntry: () => mockKycEntry }))
jest.mock('@/utils/history.utils', () => ({
    completeHistoryEntry: jest.fn(),
    dedupeHistoryEntriesByUuid: (entries: unknown[]) => entries,
}))
jest.mock('@/components/Kyc/KycStatusItem', () => ({
    KycStatusItem: () => <div data-testid="kyc-row" />,
    isKycStatusItem: (item: { isKyc?: boolean }) => item.isKyc === true,
}))
jest.mock('@/components/Badges/BadgeStatusItem', () => ({ BadgeStatusItem: () => null }))
jest.mock('@/components/Badges/badge.types', () => ({ isBadgeHistoryItem: () => false }))
// the header's trailing slot is what this file checks; the real header pulls in the banner shell
jest.mock('@/components/Global/NavHeader', () => {
    function MockNavHeader({ rightElement }: { rightElement?: React.ReactNode }) {
        return <div>{rightElement}</div>
    }
    return MockNavHeader
})
jest.mock('@/components/Global/Loading', () => () => null)
jest.mock('@/components/Global/EmptyStates/NoDataEmptyState', () => () => null)
jest.mock('@/components/TransactionDetails/transactionTransformer', () => ({
    mapTransactionDataForDrawer: () => ({
        transactionCardType: 'send',
        transactionDetails: { id: 'tx-1', userName: 'bob', amount: '12.5', status: 'completed', initials: 'B' },
    }),
}))
jest.mock('@/components/TransactionDetails/TransactionCard', () => () => null)

import HistoryPage from '../page'

describe('HistoryPage export button', () => {
    beforeEach(() => {
        mockEntries = []
        mockKycEntry = null
    })

    it('links the header export button to the statements page when the list has payments', () => {
        mockEntries = [mockPayment]
        mockKycEntry = mockKycRow
        render(<HistoryPage />)
        const link = screen.getByRole('link', { name: 'statements.title' })
        expect(link).toHaveAttribute('href', '/profile/statements')
    })

    it('hides the export button when the list holds only the ID check row', () => {
        mockKycEntry = mockKycRow
        render(<HistoryPage />)
        expect(screen.getByTestId('kyc-row')).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'statements.title' })).not.toBeInTheDocument()
    })
})
