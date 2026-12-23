/** A failed accounts read reports zero slots held: the drawer must not turn that into a count of free slots. */
import { renderHook } from '@testing-library/react'
import { corridorRecord } from '@/features/deposit-accounts/rails'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import { useAccountsDrawerModel } from '../useAccountsDrawerModel'

let mockIsError = false
const mockCapabilities = withFeatureReport({ rails: [], nextActions: [] }, { identity: { status: 'verified' } })
const mockGates = corridorRecord(() => ({ kind: 'ready' }))

jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/hooks/useBridgeTosAccepted', () => ({
    useAcceptedBridgeTosKeys: () => new Set(),
    applyBridgeTosAccepted: (features: unknown) => features,
}))
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ capabilities: mockCapabilities }) }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isTerminalFailure: false }),
}))
jest.mock('@/hooks/useVerification', () => ({ useVerification: () => ({ identityVerified: true }) }))
jest.mock('@/features/deposit-accounts/useResidenceIso2s', () => ({ useResidenceIso2s: () => ['DE'] }))
jest.mock('@/features/deposit-accounts/useDepositAccountsEnabled', () => ({ useDepositAccountsEnabled: () => true }))
jest.mock('@/features/deposit-accounts/useDepositAccounts', () => ({
    useDepositAccounts: () => ({
        isLoading: false,
        isError: mockIsError,
        corridors: [],
        accounts: {},
        claimable: {},
        unavailable: {},
        gates: mockGates,
        slotsHeld: 0,
    }),
}))

it.each([
    [false, 2],
    [true, undefined],
])('accounts read failed: %s, slots left: %s', (isError, slotsLeft) => {
    mockIsError = isError
    const { model } = renderHook(() => useAccountsDrawerModel(true)).result.current
    expect(model?.mine.some((row) => row.link === 'set-up')).toBe(true)
    expect(model?.slotsLeft).toBe(slotsLeft)
})
