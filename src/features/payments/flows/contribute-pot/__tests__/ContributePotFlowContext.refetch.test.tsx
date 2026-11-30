import React, { type ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IntlWrapper } from '@/test-utils/intl'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import type { TRequestResponse } from '@/services/services.types'

// TASK-23856: the payer page read the request once and refetched only the
// remainder. After Hugo paid $40.65 of $99.16 the screen knew "$58.51 left"
// but not Hugo, so it suggested the whole $58.51. Both now refetch together.

const mockGet = jest.fn()
const mockPayAmounts = jest.fn()
jest.mock('@/services/requests', () => ({
    requestsApi: {
        get: (...args: unknown[]) => mockGet(...args),
        payAmounts: (...args: unknown[]) => mockPayAmounts(...args),
    },
}))
jest.mock('@/features/payments/shared/hooks/useChargeManager', () => ({
    useChargeManager: () => ({ createCharge: jest.fn() }),
}))
jest.mock('@/features/payments/shared/hooks/usePaymentRecorder', () => ({
    usePaymentRecorder: () => ({ recordPayment: jest.fn() }),
}))
jest.mock('@/hooks/wallet/useWallet', () => ({
    useWallet: () => ({ address: undefined, sendMoney: jest.fn(), hasSufficientSpendableBalance: () => true }),
}))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => String }))
let mockRequesterProfile: { isVerified: boolean } | null = null
jest.mock('@/lib/person/usePerson', () => ({ usePerson: () => ({ profile: mockRequesterProfile }) }))

import { ContributePotFlowProvider } from '../ContributePotFlowContext'
import { useContributePotFlow } from '../useContributePotFlow'

const hugoCharge = {
    uuid: 'charge-hugo',
    createdAt: '2026-10-19T19:34:13Z',
    tokenAmount: '40.65',
    tokenDecimals: 6,
    settledAmount: '40.65',
    payments: [],
    fulfillmentPayment: { status: 'SUCCESSFUL', payerAddress: '0xhugo', payerAccount: { user: { username: 'hugo' } } },
}

const request = (charges: unknown[], totalCollectedAmount: number) =>
    ({
        uuid: 'request-1',
        tokenAmount: '99.16',
        recipientAddress: '0x1111111111111111111111111111111111111111',
        recipientAccount: { userId: 'requester', identifier: '0x1', type: 'peanut-wallet', user: { username: 'ana' } },
        charges,
        totalCollectedAmount,
    }) as unknown as TRequestResponse

const left = (amount: string) => ({
    requestCurrency: 'USD',
    requestAmount: '99.16',
    remainingAmount: amount,
    rails: [{ kind: 'peanut_balance', payerAmount: { amount, currency: 'USD' } }],
})

const renderFlow = (
    initialRequest: TRequestResponse = request([], 0),
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
) => {
    const Nuqs = withNuqsTestingAdapter({ hasMemory: true })
    const wrapper = ({ children }: { children: ReactNode }) => (
        <IntlWrapper>
            <Nuqs>
                <QueryClientProvider client={client}>
                    <ContributePotFlowProvider initialRequest={initialRequest}>{children}</ContributePotFlowProvider>
                </QueryClientProvider>
            </Nuqs>
        </IntlWrapper>
    )
    return renderHook(() => useContributePotFlow(), { wrapper })
}

beforeEach(() => {
    jest.clearAllMocks()
    mockPayAmounts.mockResolvedValue(left('99.16'))
})

test('a refetch reads the new contributor together with the new remainder', async () => {
    const { result } = renderFlow()
    await waitFor(() => expect(result.current.remainingAmount).toBeCloseTo(99.16, 2))
    expect(result.current.sliderDefaults.suggestedAmount).toBeCloseTo(99.16, 2)

    // Hugo pays $40.65 meanwhile
    mockGet.mockResolvedValue(request([hugoCharge], 40.65))
    mockPayAmounts.mockResolvedValue(left('58.51'))
    await act(async () => {
        await result.current.refetchRequestPot()
    })

    // react-query hands the new data to React on its next tick
    await waitFor(() => expect(result.current.remainingAmount).toBeCloseTo(58.51, 2))
    expect(result.current.contributors.map((c) => c.amount)).toEqual(['40.65'])
    // the median contribution, not the whole remainder
    expect(result.current.sliderDefaults.suggestedAmount).toBeCloseTo(40.65, 2)
})

test('coming back to the amount screen reads the request again', async () => {
    const { result } = renderFlow()
    await waitFor(() => expect(mockPayAmounts).toHaveBeenCalledTimes(1))
    // the page wrapper's read is the starting data: no second read on load
    expect(mockGet).not.toHaveBeenCalled()

    mockGet.mockResolvedValue(request([hugoCharge], 40.65))
    act(() => result.current.setCurrentView('EXTERNAL_WALLET'))
    act(() => result.current.setCurrentView('INITIAL'))

    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(result.current.contributors).toHaveLength(1))
    expect(mockPayAmounts).toHaveBeenCalledTimes(2)
})

// Chip on ui#3756: `initialData` only seeds an empty cache. Reopening the same
// pot within 30 s served the cached request from the last visit, though the
// page wrapper had just read a newer one.
test('a revisit shows the contributors the page just read, not the cached ones', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const firstVisit = renderFlow(request([], 0), client)
    await waitFor(() => expect(firstVisit.result.current.contributors).toHaveLength(0))
    firstVisit.unmount()

    // Hugo paid meanwhile; the wrapper's read on the second visit has him
    mockPayAmounts.mockResolvedValue(left('58.51'))
    const secondVisit = renderFlow(request([hugoCharge], 40.65), client)

    await waitFor(() => expect(secondVisit.result.current.contributors.map((c) => c.amount)).toEqual(['40.65']))
    // the wrapper's read is fresh: no extra request read on the way
    expect(mockGet).not.toHaveBeenCalled()
})

// TASK-21376: the card ticked every requester with a Peanut account (!!userId);
// the contacts list shows the profile's verified flag
test.each([
    [false, { isVerified: false }],
    [true, { isVerified: true }],
])('the requester reads verified=%s, as their profile says', (expected, profile) => {
    mockRequesterProfile = profile
    const { result } = renderFlow()
    expect(result.current.recipient?.userId).toBe('requester')
    expect(result.current.recipient?.isVerified).toBe(expected)
})
