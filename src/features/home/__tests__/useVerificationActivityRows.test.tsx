/**
 * The Activity rows read the held accounts (TASK-25133, B2), but that read never hides a row it does not
 * concern (review Y1): the card row needs no account read, and a failed read leaves the report to decide.
 */
import React from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { useVerificationActivityRows } from '../useVerificationActivityRows'

const READY: FeatureReportEntry = { state: 'ready' }
const IN_REVIEW: FeatureReportEntry = { state: 'setting_up', inReview: true }

const baseFeatures = withFeatureReport({ rails: [], nextActions: [] }).features!
const mockReport: FeatureReport = {
    ...baseFeatures,
    bank: { ...READY, accounts: { USD: IN_REVIEW, EUR: READY } },
    card: IN_REVIEW,
}

const mockFetchDepositAccounts = jest.fn()

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'user-1', isActivated: true } }, userId: 'user-1' }),
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: { features: mockReport } }) }))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: true }) }))
jest.mock('@/services/deposit-accounts', () => ({
    ...jest.requireActual('@/services/deposit-accounts'),
    fetchDepositAccounts: () => mockFetchDepositAccounts(),
}))

const USD_ROW = { kind: 'account', account: { currency: 'USD', transfer: false }, word: 'under_review' }
const CARD_ROW = { kind: 'card', word: 'under_review' }

function renderRows() {
    // the read retries as in the app, slowly enough that the test sees the state between two tries
    const client = new QueryClient({ defaultOptions: { queries: { retry: 3, retryDelay: 60_000 } } })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    return renderHook(() => useVerificationActivityRows(true), { wrapper })
}

describe('useVerificationActivityRows and the held-accounts read', () => {
    it('shows the card row while the read loads; the account rows wait for it', () => {
        mockFetchDepositAccounts.mockReturnValue(new Promise(() => {}))
        const { result } = renderRows()
        expect(result.current).toEqual([CARD_ROW])
    })

    it('shows every row from the report when the read fails, without waiting for the retries', async () => {
        mockFetchDepositAccounts.mockRejectedValue(new Error('500'))
        const { result } = renderRows()
        await waitFor(() => expect(result.current).toEqual([USD_ROW, CARD_ROW]))
    })

    it('reads a held account by its own status once the read answers', async () => {
        mockFetchDepositAccounts.mockResolvedValue({
            accounts: [{ id: 'acc-1', railId: 'bridge.ach_us', status: 'active', isPrimary: true }],
            claimable: [],
            unavailable: [],
        })
        const { result } = renderRows()
        await waitFor(() => expect(result.current).toEqual([CARD_ROW]))
    })
})
