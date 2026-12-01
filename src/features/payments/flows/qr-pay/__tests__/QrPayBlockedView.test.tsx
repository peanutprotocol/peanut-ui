/**
 * The failed-scan card. A scan the API refuses for identity (MANTECA_KYC_REQUIRED)
 * used to end on "Go back" alone, while the capabilities said the user could pay
 * (TASK-23747). The card now starts the verification, unless the ID check already
 * ended on a final decision: then it says so and offers support.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import type { IdentityVerification } from '@/types/capabilities'
import { QrPayBlockedView } from '../views/QrPayBlockedView'

jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
const mockSetSupportOpen = jest.fn()
const mockOpenSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ setIsSupportModalOpen: mockSetSupportOpen, openSupportWithMessage: mockOpenSupport }),
}))
let mockIdentity: IdentityVerification = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({ identity: mockIdentity }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-a' } } }) }))

const mockStartVerification = jest.fn()
const mockOnBack = jest.fn()
const flow = {
    view: 'INIT_ERROR',
    paymentMethodName: 'Pix',
    errorInitiatingPayment: en.qrPay.errors.kycRequired,
    initErrorNeedsSupport: false,
    initErrorNeedsVerification: true,
    targetMantecaCountry: 'BR',
    gate: { isTerminalFailure: false, startVerification: mockStartVerification, sumsubFlow: { isLoading: false } },
    onBack: mockOnBack,
    retryOrderNotReady: jest.fn(),
}
jest.mock('../QrPayFlowContext', () => ({ useQrPayFlow: () => flow }))

beforeEach(() => {
    jest.clearAllMocks()
    Object.assign(flow, {
        errorInitiatingPayment: en.qrPay.errors.kycRequired,
        initErrorNeedsSupport: false,
        initErrorNeedsVerification: true,
    })
    flow.gate.isTerminalFailure = false
    mockIdentity = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
})

describe('QrPayBlockedView — failed scan', () => {
    it('a refusal for identity starts QR pool verification without a target country', () => {
        const { container } = renderWithIntl(<QrPayBlockedView />)

        expect(screen.getByText(en.qrPay.errors.kycRequired)).toBeInTheDocument()
        expect(container.querySelector('[data-mascot-pose="sad"]')).toHaveAttribute('aria-hidden', 'true')
        fireEvent.click(screen.getByRole('button', { name: en.qrPay.kyc.unlockCta }))

        expect(mockStartVerification).toHaveBeenCalledWith()
        // Go back stays, as the second choice
        fireEvent.click(screen.getByRole('button', { name: en.qrPay.maintenance.goBack }))
        expect(mockOnBack).toHaveBeenCalled()
    })

    it('an ID check that ended on a final decision offers support, never a verification', () => {
        flow.gate.isTerminalFailure = true
        renderWithIntl(<QrPayBlockedView />)

        expect(screen.getByText(en.kyc.terminalDescription)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.qrPay.kyc.unlockCta })).not.toBeInTheDocument()
        // support opens prefilled by the one rejection rule
        fireEvent.click(screen.getByRole('button', { name: en.qrPay.havingTrouble }))
        expect(mockOpenSupport.mock.calls[0][0]).toContain('My ID check didn’t go through')
    })

    // TASK-25133 item 8: a duplicate says the one rule's message here too
    it('a final duplicate says the duplicate message and prefills support for it', () => {
        flow.gate.isTerminalFailure = true
        mockIdentity = {
            status: 'failed',
            canRetry: false,
            rejectType: 'FINAL',
            rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
            reason: { code: 'duplicate_account', userMessage: 'On another account.' },
        }
        renderWithIntl(<QrPayBlockedView />)

        expect(screen.getByText(en.kyc.rejectActions.other_account.description)).toBeInTheDocument()
        expect(screen.queryByText(en.kyc.terminalDescription)).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: en.qrPay.havingTrouble }))
        expect(mockOpenSupport.mock.calls[0][0]).toContain('my documents are already on another Peanut account')
    })

    it('any other refusal keeps the card as it was', () => {
        Object.assign(flow, { initErrorNeedsVerification: false, errorInitiatingPayment: en.qrPay.errors.pixDecode })
        renderWithIntl(<QrPayBlockedView />)

        expect(screen.getByText(en.qrPay.errors.pixDecode)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: en.qrPay.kyc.unlockCta })).not.toBeInTheDocument()
    })
})
