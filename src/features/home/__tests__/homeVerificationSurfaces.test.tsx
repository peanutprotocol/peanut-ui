jest.mock('@/utils/native-platform', () => require('@/test-utils/native-platform-mock').createNativePlatformMock())

/**
 * Home after onboarding (TASK-25133, spec 6.2): the one card for an account step, shown only while no
 * account works; the ID check's two cards; the Activity row and where its tap goes.
 */
import React from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl as render } from '@/test-utils/intl'
import type { FeatureReportEntry, IdentityVerification, NextAction } from '@/types/capabilities'
import { withFeatureReport } from '@/test-utils/featureReport.fixture'
import VerificationDueSurface from '@/features/attention/surfaces/zone/VerificationDueSurface'
import { IdentityTaskCard } from '../components/IdentityTaskCard'
import { VerificationActivityRow } from '../components/VerificationActivityRow'

const ADDRESS_ACTION: NextAction = {
    key: 'sumsub:address_of_residence',
    kind: 'sumsub',
    purpose: 'unlock-bridge',
    levelKey: 'address_of_residence',
}
const ADDRESS: FeatureReportEntry = { state: 'action_required', action: ADDRESS_ACTION.key }
const ON: FeatureReportEntry = { state: 'on' }

let mockBank: Record<string, FeatureReportEntry> = {}
let mockLocal: Record<string, FeatureReportEntry> = {}
let mockIdentity: IdentityVerification = { status: 'verified' }
const mockCapabilities = () => {
    const capabilities = withFeatureReport({ rails: [], nextActions: [ADDRESS_ACTION] }, { identity: mockIdentity })
    capabilities.features!.bank.accounts = mockBank
    capabilities.features!.local.accounts = mockLocal
    return capabilities
}
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ nextActions: [ADDRESS_ACTION], rails: [], capabilities: mockCapabilities() }),
}))
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({
        user: { user: { userId: 'user-1' }, identityVerification: mockIdentity, capabilities: mockCapabilities() },
        fetchUser: jest.fn(),
    }),
}))
jest.mock('@/utils/general.utils', () => ({
    getUserPreferences: () => ({}),
    updateUserPreferences: jest.fn(),
}))
const mockOpenSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContext: () => ({ openSupportWithMessage: mockOpenSupport }),
}))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/hooks/useMultiPhaseKycFlow', () => ({
    useMultiPhaseKycFlow: () => ({ isLoading: false, error: null }),
}))
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
jest.mock('@/hooks/useEeaUpliftFunnel', () => ({
    useEeaUpliftFunnel: () => ({ trackStarted: jest.fn(), trackCompleted: jest.fn(), reset: jest.fn() }),
}))
jest.mock('@/components/Kyc/KycStatusDrawer', () => ({
    KycStatusDrawer: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div>identity-status-drawer</div> : null),
}))

const Surface = () => (
    <VerificationDueSurface
        askId="verification-due"
        mode="ask"
        onActed={jest.fn()}
        onDismissed={jest.fn()}
        onSnoozed={jest.fn()}
    />
)

beforeEach(() => {
    jest.clearAllMocks()
    mockBank = {}
    mockLocal = {}
    mockIdentity = { status: 'verified' }
})

describe('the one card for an account step', () => {
    it('while no account works: one more document, for the USD account, with its step and the details', () => {
        mockBank = { USD: ADDRESS, EUR: ADDRESS }
        render(<Surface />)
        expect(screen.getByText('One more document needed')).toBeInTheDocument()
        expect(screen.getByText('We need a proof of address for the USD account.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Add a proof of address' })).toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'See details' })).toHaveAttribute(
            'href',
            '/home?verification=account&verificationFor=USD'
        )
    })

    it('with an account that works, Home shows no card: the request stays in the Accounts drawer', () => {
        mockBank = { USD: ON, EUR: ADDRESS }
        const { container } = render(<Surface />)
        expect(container).toBeEmptyDOMElement()
    })
})

describe("the ID check's cards", () => {
    it('the selfie retake opens the identity status, which starts the retake', () => {
        render(<IdentityTaskCard kind="selfie_retake" />)
        expect(screen.getByText('The selfie needs a retake')).toBeInTheDocument()
        expect(screen.getByText('The ID check needs a new selfie.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Retake selfie' }))
        expect(screen.getByText('identity-status-drawer')).toBeInTheDocument()
    })

    it('the final refusal opens support', () => {
        mockIdentity = { status: 'failed', canRetry: false }
        render(<IdentityTaskCard kind="documents_refused" />)
        expect(screen.getByText('The documents were not accepted')).toBeInTheDocument()
        expect(screen.getByText('The ID check cannot continue.')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport).toHaveBeenCalledTimes(1)
    })
})

describe('the Activity row', () => {
    it('an account request: its name, what it is, its pill; the tap opens Verification with its drawer', () => {
        render(
            <VerificationActivityRow
                row={{ kind: 'account', account: { currency: 'EUR', transfer: false }, word: 'under_review' }}
                position="solo"
            />
        )
        expect(screen.getByText('EUR account')).toBeInTheDocument()
        expect(screen.getByText('Account request')).toBeInTheDocument()
        expect(screen.getByText('Under review')).toBeInTheDocument()
        fireEvent.click(screen.getByText('EUR account'))
        expect(mockPush).toHaveBeenCalledWith('/settings/verification?verification=account&verificationFor=EUR')
    })

    it('a card request opens the card drawer', () => {
        render(<VerificationActivityRow row={{ kind: 'card', word: 'not_approved' }} position="solo" />)
        expect(screen.getByText('Card request')).toBeInTheDocument()
        expect(screen.getByText('Not approved')).toBeInTheDocument()
        fireEvent.click(screen.getByText('Peanut Card'))
        expect(mockPush).toHaveBeenCalledWith('/settings/verification?verification=card')
    })
})
