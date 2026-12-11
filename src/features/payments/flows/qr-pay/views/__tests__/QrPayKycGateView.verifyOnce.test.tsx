/**
 * QR pay's own unlock offer: a verify-once user goes straight to /verify and
 * never sees it; a user on today's flow keeps it.
 */
/** @jest-environment jsdom */
import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { findKycDocumentPlan, getKycDocumentStatus } from '@/app/actions/kyc-workflow'
import { QrKycState } from '@/constants/kyc.consts'
import { safeReverificationReturnTo } from '@/utils/kyc-reverification'
import { QrPayKycGateView } from '../QrPayKycGateView'

const mockPush = jest.fn()
const mockReplace = jest.fn()
let mockScannedCountry: string
let mockRefusal: string | null
let mockIdentity: { status: string; notSubmitted?: boolean }
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
    usePathname: () => '/qr-pay',
}))
jest.mock('@/app/actions/kyc-workflow', () => ({ findKycDocumentPlan: jest.fn(), getKycDocumentStatus: jest.fn() }))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ identity: mockIdentity, isTerminalFailure: false }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/components/Kyc/modals/KycRegionRestrictedModal', () => ({ KycRegionRestrictedModal: () => null }))
jest.mock('../../QrPayFlowContext', () => ({
    useQrPayFlow: () => ({
        gate: {
            kycGateState: QrKycState.REQUIRES_IDENTITY_VERIFICATION,
            isQrUnlockRefused: !!mockRefusal,
            unlockError: mockRefusal,
            sumsubFlow: { error: null },
            startVerification: jest.fn(),
        },
        methodIcon: undefined,
        targetMantecaCountry: mockScannedCountry,
        onBack: jest.fn(),
    }),
}))

const plan = (flow: string | null) => ({
    available: flow !== null,
    routes: [],
    flow,
    features: { qr: true, bank: false, local: false, card: false },
})
const renderView = () =>
    render(
        <IntlWrapper>
            <QrPayKycGateView />
        </IntlWrapper>
    )

beforeEach(() => {
    jest.clearAllMocks()
    mockScannedCountry = 'AR'
    mockRefusal = null
    mockIdentity = { status: 'not_started' }
    jest.mocked(getKycDocumentStatus).mockResolvedValue('NOT_STARTED')
})

it('keeps the stored refusal visible with a way back', () => {
    mockRefusal = 'QR payments are unavailable for this account.'
    renderView()
    expect(screen.getByText(mockRefusal)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go Back' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Verify identity' })).not.toBeInTheDocument()
    expect(findKycDocumentPlan).not.toHaveBeenCalled()
})

it('sends users on /qr-pay straight to /verify, including when plan flow is null', async () => {
    // the scan lives in the page URL; the check returns to it, as "Add $X" does (ui#4339)
    const scan = '/qr-pay?qrCode=mercadopago%253A%252F%252Fpay%253Fid%253D123&t=1700000000000&type=MERCADO_PAGO'
    window.history.replaceState(null, '', scan)
    jest.mocked(findKycDocumentPlan).mockResolvedValue(plan('verify-once') as never)
    const { unmount } = renderView()
    // the gate is the whole page: back from /verify must not land on it again (TASK-25011)
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/verify?returnTo=${encodeURIComponent(scan)}`))
    // /verify and /verified keep it whole, so their way back opens this same scan
    expect(safeReverificationReturnTo(scan)).toBe(scan)
    expect(mockPush).not.toHaveBeenCalled()
    expect(screen.queryByText('Unlock QR payments')).not.toBeInTheDocument()
    unmount()

    jest.mocked(findKycDocumentPlan).mockResolvedValue(plan(null) as never)
    mockReplace.mockClear()
    renderView()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/verify?returnTo=${encodeURIComponent(scan)}`))
    expect(mockPush).not.toHaveBeenCalled()
})

it('a residence closed to verification is not sent back to the scan', async () => {
    window.history.replaceState(null, '', '/qr-pay?qrCode=x&t=1')
    jest.mocked(findKycDocumentPlan).mockResolvedValue({
        ...plan('verify-once'),
        unavailableReason: 'residence_not_supported',
    } as never)
    renderView()
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/verify?reason=residence_not_supported'))
})

it.each(['AR', 'BR'])('keeps the %s QR unlock independent of the local-account plan', async (country) => {
    mockScannedCountry = country
    jest.mocked(findKycDocumentPlan).mockImplementation(async (_source, _signal, feature) => {
        return (
            feature === 'local'
                ? {
                      ...plan(null),
                      entry: {
                          kind: 'reverify_for_feature',
                          feature: 'local',
                          targetProvider: 'MANTECA',
                          attemptId: null,
                      },
                  }
                : plan(null)
        ) as never
    })

    renderView()
    await waitFor(() => expect(findKycDocumentPlan).toHaveBeenCalled())
    expect(jest.mocked(findKycDocumentPlan).mock.calls.every(([, , feature]) => feature === 'qr')).toBe(true)
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/verify(\?|$)/)))
    expect(mockPush).not.toHaveBeenCalled()
})

// TASK-25514: the QR gate by where the ID check stands
describe('the QR gate by where the ID check stands', () => {
    beforeEach(() => {
        jest.mocked(findKycDocumentPlan).mockResolvedValue(plan('verify-once') as never)
    })

    it('never started: routes straight to /verify', async () => {
        renderView()
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/verify(\?|$)/)))
    })

    it('started, scan not sent: continues via /verify without showing legacy unlock CTA', async () => {
        mockIdentity = { status: 'action_required', notSubmitted: true }
        jest.mocked(getKycDocumentStatus).mockResolvedValue('ACTION_REQUIRED' as never)
        renderView()
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/verify(\?|$)/)))
        expect(screen.queryByRole('button', { name: 'Verify identity' })).not.toBeInTheDocument()
    })

    it('started, scan not sent, on the verify-once flow: goes straight to /verify, which resumes it', async () => {
        mockIdentity = { status: 'action_required', notSubmitted: true }
        jest.mocked(getKycDocumentStatus).mockResolvedValue('ACTION_REQUIRED' as never)
        jest.mocked(findKycDocumentPlan).mockResolvedValue(plan('verify-once') as never)
        renderView()
        await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expect.stringMatching(/^\/verify(\?|$)/)))
    })

    it('sent, in review: says so, never sends the user to verify again', async () => {
        mockIdentity = { status: 'processing' }
        jest.mocked(findKycDocumentPlan).mockResolvedValue(plan('verify-once') as never)
        renderView()
        expect(screen.getByText('Documents in review')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument()
        expect(screen.queryByText('Unlock QR payments')).not.toBeInTheDocument()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(findKycDocumentPlan).not.toHaveBeenCalled()
        expect(mockReplace).not.toHaveBeenCalled()
    })

    it('verified identity on /qr-pay stays in the unlock gate instead of auto-redirecting to /verify', async () => {
        mockIdentity = { status: 'verified' }
        renderView()
        expect(screen.getByText('Unlock QR payments')).toBeInTheDocument()
        await new Promise((resolve) => setTimeout(resolve, 0))
        expect(findKycDocumentPlan).not.toHaveBeenCalled()
        expect(mockReplace).not.toHaveBeenCalled()
    })
})
