/**
 * Every verification entry point (card hold, home, drawers) routes through
 * IdentityRestartFlow (`/verify?step=id&restart=1`) when a document restart is
 * due, or `/verify` otherwise, while honoring outage and region short-circuits.
 */
import { act, render, renderHook, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { VerifySource } from '../verifySource'
import { useIdentityCheckStart } from '../useIdentityCheckStart'

const mockPush = jest.fn()
let mockNeedsDocumentRestart = false
let mockIsKycDegraded = false
let mockIsRegionRestricted = false
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush, replace: jest.fn() }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'u1' } } }) }))
jest.mock('@/features/paperwork-verification/usePaperworkVerificationStart', () => ({
    usePaperworkVerificationStart: () => async () => '/verify',
}))
jest.mock('@/hooks/useKycDegraded', () => ({
    useKycDegraded: () => mockIsKycDegraded,
}))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({
        needsDocumentRestart: mockNeedsDocumentRestart,
        isRegionRestricted: mockIsRegionRestricted,
    }),
}))
jest.mock('@/components/Kyc/KycDegradedModal', () => ({
    KycDegradedModal: ({ visible }: { visible: boolean }) => (visible ? <div>degraded</div> : null),
}))
jest.mock('@/components/Kyc/modals/KycRegionRestrictedModal', () => ({
    KycRegionRestrictedModal: ({ visible }: { visible: boolean }) => (visible ? <div>region-restricted</div> : null),
}))

async function startFrom(source: VerifySource) {
    const { result } = renderHook(() => useIdentityCheckStart({ source }))
    await act(() => result.current.start())
    return result.current
}

beforeEach(() => {
    jest.clearAllMocks()
    mockNeedsDocumentRestart = false
    mockIsKycDegraded = false
    mockIsRegionRestricted = false
})

it('on the card page, routes to /verify?step=id&restart=1 when a document restart is due', async () => {
    mockNeedsDocumentRestart = true
    await startFrom('card')
    expect(mockPush).toHaveBeenCalledWith('/verify?step=id&restart=1')
})

it('opens /verify directly when no restart is due', async () => {
    await startFrom('home')
    expect(mockPush).toHaveBeenCalledWith('/verify')
})

it('opens the outage drawer instead of navigating when KYC is degraded', async () => {
    mockIsKycDegraded = true
    const hook = await startFrom('card')
    expect(mockPush).not.toHaveBeenCalled()
    render(<>{hook.modals as ReactNode}</>)
    expect(screen.getByText('degraded')).toBeInTheDocument()
})

it('opens the region-restricted drawer instead of navigating when jurisdiction is blocked', async () => {
    mockIsRegionRestricted = true
    const hook = await startFrom('home')
    expect(mockPush).not.toHaveBeenCalled()
    render(<>{hook.modals as ReactNode}</>)
    expect(screen.getByText('region-restricted')).toBeInTheDocument()
})
