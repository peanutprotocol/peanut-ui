import React, { type ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { IntlWrapper } from '@/test-utils/intl'
import { withNuqsTestingAdapter } from 'nuqs/adapters/testing'
import type { TRequestResponse } from '@/services/services.types'

// PEANUT-UI-V2V: a pay-amounts body with no rails array reached the pay
// screen's totals and crashed it on `rails.find`. The real requestsApi runs
// here over that body; the screen falls back to the request's own figures.

const mockServerFetch = jest.fn()
jest.mock('@/utils/api-fetch', () => ({ serverFetch: (...args: unknown[]) => mockServerFetch(...args) }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn(), captureException: jest.fn() }))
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
jest.mock('@/lib/person/usePerson', () => ({ usePerson: () => ({ profile: null }) }))

import { ContributePotFlowProvider } from '../ContributePotFlowContext'
import { useContributePotFlow } from '../useContributePotFlow'

const REQUEST = {
    uuid: 'request-1',
    tokenAmount: '99.16',
    recipientAddress: '0x1111111111111111111111111111111111111111',
    recipientAccount: { userId: 'requester', identifier: '0x1', type: 'peanut-wallet', user: { username: 'ana' } },
    charges: [],
    totalCollectedAmount: 40,
} as unknown as TRequestResponse

const renderFlow = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const Nuqs = withNuqsTestingAdapter({ hasMemory: true })
    const wrapper = ({ children }: { children: ReactNode }) => (
        <IntlWrapper>
            <Nuqs>
                <QueryClientProvider client={client}>
                    <ContributePotFlowProvider initialRequest={REQUEST}>{children}</ContributePotFlowProvider>
                </QueryClientProvider>
            </Nuqs>
        </IntlWrapper>
    )
    return renderHook(() => useContributePotFlow(), { wrapper })
}

test.each([
    ['an empty body', {}],
    ['rails that are not an array', { requestCurrency: 'USD', requestAmount: '99.16', rails: null }],
])('a pay-amounts read with %s leaves the remainder to the request, with no crash', async (_, body) => {
    mockServerFetch.mockResolvedValue({ ok: true, status: 200, statusText: 'OK', json: async () => body })

    const { result } = renderFlow()

    await waitFor(() =>
        expect(mockServerFetch).toHaveBeenCalledWith('/requests/request-1/pay-amounts', { method: 'GET' })
    )
    // what the request asks less what its charges paid, as before the route existed
    await waitFor(() => expect(result.current.remainingAmount).toBeCloseTo(59.16, 2))
})
