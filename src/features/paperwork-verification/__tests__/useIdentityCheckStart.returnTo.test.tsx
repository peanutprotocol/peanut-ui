/**
 * The one ID-check start (R171 journey review): a place that holds a task names where /verify ends, so
 * the check returns to it. Outside the kyc-paperwork-verification rollout there is no /verify to open
 * (it sends the user to /home): today's start modal opens over the place instead.
 */
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { DrawerIdentityCheck } from '@/features/add-money/drawer/DrawerIdentityCheck'
import { useIdentityCheckStart } from '../useIdentityCheckStart'

const mockPush = jest.fn()
const mockReplace = jest.fn()
let mockPath: string | null = '/verify'
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ openSupportWithMessage: jest.fn() }) }))
jest.mock('@/features/payments/flows/qr-pay/useQrIdentityCheck', () => ({
    useQrIdentityCheck: () => ({ start: jest.fn(), modals: null }),
}))
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => mockPath,
}))
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: false, card: false }),
}))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({ useMultiPhaseKycFlow: () => ({ showWrapper: false }) }))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/InitiateKycModal', () => ({
    InitiateKycModal: ({ visible }: { visible: boolean }) => (visible ? <p>start modal</p> : null),
}))

const kycFlow = { showWrapper: false } as unknown as ReturnType<typeof useMultiPhaseKycFlow>

beforeEach(() => {
    jest.clearAllMocks()
    mockPath = '/verify'
    window.sessionStorage.clear()
})

it('opens /verify with the place to return to, read as it opens, and names the place as the source', async () => {
    let place = '/send/ana?amount=50'
    const { result } = renderHook(() => useIdentityCheckStart(kycFlow, { source: 'send', returnTo: () => place }))
    place = '/send/ana?amount=80'
    await act(() => result.current.start())
    expect(mockPush).toHaveBeenCalledWith(`/verify?returnTo=${encodeURIComponent('/send/ana?amount=80')}`)
    expect(window.sessionStorage.getItem('peanut:verify-source-pending')).toBe('send')
})

it('opens plain /verify for a caller that names no place', async () => {
    const { result } = renderHook(() => useIdentityCheckStart(kycFlow))
    await act(() => result.current.start())
    expect(mockPush).toHaveBeenCalledWith('/verify')
})

it('outside the rollout: today’s start modal opens over the place, never /verify', async () => {
    mockPath = null
    const { result } = renderHook(() =>
        useIdentityCheckStart(kycFlow, { source: 'send', returnTo: () => '/send/ana?amount=50' })
    )
    await act(() => result.current.start())
    expect(mockPush).not.toHaveBeenCalled()
    render(<>{result.current.modals as ReactNode}</>)
    expect(screen.getByText('start modal')).toBeInTheDocument()
})

it('the Add money drawer’s check starts once, as it mounts, and ends back on the place', async () => {
    const { rerender } = render(<DrawerIdentityCheck source="card" returnTo={() => '/card?card_step=funding'} />)
    rerender(<DrawerIdentityCheck source="card" returnTo={() => '/card?card_step=funding'} />)
    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1))
    expect(mockPush).toHaveBeenCalledWith('/verify?returnTo=%2Fcard%3Fcard_step%3Dfunding')
    expect(window.sessionStorage.getItem('peanut:verify-source-pending')).toBe('card')
})
