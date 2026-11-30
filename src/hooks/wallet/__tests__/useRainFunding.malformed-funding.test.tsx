import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { captureMessage } from '@/utils/sentry-lazy'

// Release 171 chaos test: GET /rain/cards/funding answering 200 with `{}`
// crashed the card holder's screen on `management.status`. The real rainApi
// runs here over that body: the funding state reads as unknown (no status, no
// grant asked for) and the hook reports the failed read.

const mockFetchWithSentry = jest.fn()
jest.mock('@/utils/sentry.utils', () => ({
    fetchWithSentry: (...args: unknown[]) => mockFetchWithSentry(...args),
}))
jest.mock('@/utils/sentry-lazy', () => ({ captureMessage: jest.fn(), captureException: jest.fn() }))
jest.mock('js-cookie', () => ({ __esModule: true, default: { get: () => 'jwt-abc' } }))
jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/constants/zerodev.consts', () => ({
    PEANUT_WALLET_CHAIN: { id: 42161 },
    PEANUT_WALLET_TOKEN: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
}))
jest.mock('@/app/actions/clients', () => ({ peanutPublicClient: { readContract: jest.fn(), getCode: jest.fn() } }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-a' } } }) }))
jest.mock('@/context/kernelClient.context', () => ({
    useKernelClient: () => ({
        ensureClientForChain: jest.fn(),
        getPatchedSudoValidator: jest.fn(),
        rebuildClientForChain: jest.fn(),
    }),
}))
jest.mock('@/hooks/useZeroDev', () => ({
    useZeroDev: () => ({
        handleSendUserOpEncoded: jest.fn(),
        address: '0xc97fffbf8768ca90cd62fae2e313b084fe13e553',
    }),
}))
jest.mock('@/hooks/wallet/signKernelPermission', () => ({
    signKernelPermission: jest.fn(),
    PermissionWalletMismatchError: class PermissionWalletMismatchError extends Error {},
}))
jest.mock('@zerodev/permissions/policies', () => ({
    toCallPolicy: jest.fn(),
    toSignatureCallerPolicy: jest.fn(),
    CallPolicyVersion: { V0_0_4: 'V0_0_4' },
    ParamCondition: { EQUAL: 'EQUAL', LESS_THAN_OR_EQUAL: 'LESS_THAN_OR_EQUAL' },
}))
jest.mock('../useCardCollateralReturn', () => ({
    useCardCollateralReturn: () => ({ returnCollateral: jest.fn(), isReturning: false, lastError: null }),
}))

import { useRainFunding } from '../useRainFunding'

const jsonResponse = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response

let client: QueryClient
const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
)

beforeEach(() => {
    jest.clearAllMocks()
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

describe('useRainFunding over a malformed GET /rain/cards/funding', () => {
    it.each([
        ['an empty object', {}],
        ['a management without a status', { management: {} }],
    ])('reads %s as an unknown state', async (_, body) => {
        mockFetchWithSentry.mockResolvedValue(jsonResponse(body))
        const { result } = renderHook(() => useRainFunding(), { wrapper })
        await waitFor(() => expect(result.current.fundingError).toBeTruthy())
        expect(result.current.funding).toBeUndefined()
        expect(result.current.status).toBeUndefined()
        expect(result.current.needsGrant).toBeUndefined()
        expect(captureMessage).toHaveBeenCalledWith(
            'API contract error',
            expect.objectContaining({
                level: 'warning',
                extra: expect.objectContaining({ route: '/rain/cards/funding', method: 'GET' }),
            })
        )
    })
})
