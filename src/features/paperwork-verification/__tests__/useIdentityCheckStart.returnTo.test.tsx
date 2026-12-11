/**
 * The one ID-check start: a place that holds a task names where /verify ends,
 * so the check returns to it.
 */
import { act, render, renderHook, waitFor } from '@testing-library/react'
import { DrawerIdentityCheck } from '@/features/add-money/drawer/DrawerIdentityCheck'
import { useIdentityCheckStart } from '../useIdentityCheckStart'

const mockPush = jest.fn()
const mockReplace = jest.fn()
let mockPath: string | null = '/verify'
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => mockPath,
}))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ needsDocumentRestart: false, isRegionRestricted: false }),
}))
jest.mock('@/components/Kyc/KycDegradedModal', () => ({ KycDegradedModal: () => null }))
jest.mock('@/components/Kyc/modals/KycRegionRestrictedModal', () => ({ KycRegionRestrictedModal: () => null }))

beforeEach(() => {
    jest.clearAllMocks()
    mockPath = '/verify'
    window.sessionStorage.clear()
})

it('opens /verify with the place to return to, read as it opens, and names the place as the source', async () => {
    let place = '/send/ana?amount=50'
    const { result } = renderHook(() => useIdentityCheckStart({ source: 'send', returnTo: () => place }))
    place = '/send/ana?amount=80'
    await act(() => result.current.start())
    expect(mockPush).toHaveBeenCalledWith(`/verify?returnTo=${encodeURIComponent('/send/ana?amount=80')}`)
    expect(window.sessionStorage.getItem('peanut:verify-source-pending')).toBe('send')
})

it('opens plain /verify for a caller that names no place', async () => {
    const { result } = renderHook(() => useIdentityCheckStart())
    await act(() => result.current.start())
    expect(mockPush).toHaveBeenCalledWith('/verify')
})

it('opens residence refusal directly without appending returnTo', async () => {
    mockPath = '/verify?reason=residence_not_supported'
    const { result } = renderHook(() =>
        useIdentityCheckStart({ source: 'send', returnTo: () => '/send/ana?amount=50' })
    )
    await act(() => result.current.start())
    expect(mockPush).toHaveBeenCalledWith('/verify?reason=residence_not_supported')
})

it('the Add money drawer’s check starts once, as it mounts, and ends back on the place', async () => {
    const { rerender } = render(<DrawerIdentityCheck source="card" returnTo={() => '/card?card_step=funding'} />)
    rerender(<DrawerIdentityCheck source="card" returnTo={() => '/card?card_step=funding'} />)
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1))
    expect(mockPush).toHaveBeenCalledWith('/verify?returnTo=%2Fcard%3Fcard_step%3Dfunding')
    expect(window.sessionStorage.getItem('peanut:verify-source-pending')).toBe('card')
})
