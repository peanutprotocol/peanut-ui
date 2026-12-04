import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { apiFetch } from '@/utils/api-fetch'
import { captureMessage } from '@/utils/sentry-lazy'
import { useAddMoneyReadiness } from '../useAddMoneyReadiness'

// Release 171 chaos test: GET /users/deposit-accounts answering 200 with lists
// of the wrong type crashed the add-money picker, the card funding drawer and
// the accounts screen on `flatMap`. The real fetchDepositAccounts runs here
// over those bodies: the read fails, so the Add lists open the picker and
// offer no held account.

jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn() }))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn(), captureException: jest.fn() }))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: { user: { userId: 'owner' }, identityVerification: {} }, userId: 'owner' }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({
        gateFor: () => ({ kind: 'ready' }),
        capabilities: { features: undefined, routes: undefined },
        isLoading: false,
    }),
}))
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => ['PT'] }))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => true }))

const jsonResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response

const renderReadiness = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
    return renderHook(() => useAddMoneyReadiness(true), { wrapper })
}

beforeEach(() => jest.clearAllMocks())

it.each([
    ['an empty object', {}],
    ['accounts that are not a list', { depositAccounts: {}, claimable: {}, unavailable: {} }],
    ['an account with a numeric rail', { depositAccounts: [{ id: 'a1', railId: 12345 }] }],
])('opens the picker with no held account for %s', async (_, body) => {
    jest.mocked(apiFetch).mockResolvedValue(jsonResponse(body))
    const { result } = renderReadiness()
    await waitFor(() =>
        expect(captureMessage).toHaveBeenCalledWith(
            'API contract error',
            expect.objectContaining({
                level: 'warning',
                extra: expect.objectContaining({ route: '/users/deposit-accounts', method: 'GET' }),
            })
        )
    )
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.entry).toBe('picker')
    expect(result.current.ready.account).toEqual([])
})
