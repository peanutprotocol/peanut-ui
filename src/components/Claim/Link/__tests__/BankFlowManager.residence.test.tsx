/** @jest-environment jsdom */
/**
 * The bank-claim form submits straight into the Sumsub SDK — it never renders
 * InitiateKycModal on that path, so the residence choke point cannot see it.
 * A ROW intent still mints a general-level token, which is a verification a
 * bank-restricted residence can never turn into a rail, so the branch has to
 * refuse before it calls the SDK.
 */
import React from 'react'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import { BankFlowManager } from '../views/BankFlowManager.view'

let mockRestrictions = { banking: false, card: false }
let mockGateKind: { kind: string; reason?: { code: string } } = { kind: 'needs-identity' }
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => mockRestrictions,
}))

jest.mock('@/hooks/useSumsubKycFlow', () => ({
    useSumsubKycFlow: () => ({
        handleRestartIdentity: jest.fn(),
        handleSelfHealResubmit: jest.fn(),
        handleFixableGate: jest.fn(),
        isLoading: false,
        error: null,
        showWrapper: false,
    }),
}))
const mockPaperworkEntryRoute = jest.fn()
jest.mock('@/features/paperwork-verification/paperworkVerificationEntry', () => ({
    ...jest.requireActual('@/features/paperwork-verification/paperworkVerificationEntry'),
    paperworkVerificationEntryRoute: (...args: unknown[]) => mockPaperworkEntryRoute(...args),
}))

// the seam: expose the form's onSuccess as a button so the test can submit
jest.mock('@/components/AddWithdraw/DynamicBankAccountForm', () => ({
    DynamicBankAccountForm: ({ onSuccess }: { onSuccess: (p: unknown, r: unknown) => void }) => (
        <button data-testid="submit-bank-form" onClick={() => onSuccess({}, {})}>
            submit
        </button>
    ),
}))

jest.mock('@/context/ClaimBankFlowContext', () => {
    const actual = jest.requireActual('@/context/ClaimBankFlowContext')
    return {
        ...actual,
        useClaimBankFlow: () => ({
            flowStep: actual.ClaimBankFlowStep.BankDetailsForm,
            setFlowStep: jest.fn(),
            selectedCountry: { id: 'spain', path: 'spain', region: 'europe' },
            setClaimType: jest.fn(),
            setBankDetails: jest.fn(),
            justCompletedKyc: false,
            setJustCompletedKyc: jest.fn(),
            setShowVerificationModal: jest.fn(),
        }),
    }
})

jest.mock('@/hooks/useDetermineBankClaimType', () => {
    const actual = jest.requireActual('@/hooks/useDetermineBankClaimType')
    return { ...actual, useDetermineBankClaimType: () => ({ claimType: actual.BankClaimType.ReceiverKycNeeded }) }
})

jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ user: null, fetchUser: jest.fn() }),
    useOptionalAuth: () => ({ user: null }),
}))
jest.mock('@/hooks/useCapabilities', () => ({
    useCapabilities: () => ({ gateFor: () => mockGateKind }),
}))
jest.mock('@/hooks/useSavedAccounts', () => ({ __esModule: true, default: () => [] }))
jest.mock('../../useClaimLink', () => ({ __esModule: true, default: () => ({ claimLink: jest.fn() }) }))
jest.mock('@/hooks/useFriendlyError', () => ({ useFriendlyError: () => (e: unknown) => String(e) }))
jest.mock('@/hooks/useTosGuard', () => ({
    useTosGuard: () => ({ guardWithTos: jest.fn(), showBridgeTos: false, hideTos: jest.fn() }),
}))
jest.mock('@/context/ModalsContext', () => ({ useModalsContext: () => ({ setIsSupportModalOpen: jest.fn() }) }))
// the SDK host renders a headless-ui Transition that needs a `show` prop it
// only gets from real flow state; irrelevant to the branch under test
jest.mock('@/components/Kyc/SumsubKycModals', () => ({ SumsubKycModals: () => null }))
const mockPush = jest.fn()
jest.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(),
    useRouter: () => ({ push: mockPush }),
    // NavHeader mounts the maintenance Banner, which reads the pathname
    usePathname: () => '/claim',
}))

const claimLinkData = {
    amount: '1000000',
    tokenDecimals: 6,
    tokenSymbol: 'USDC',
    sender: { userId: 'sender-1' },
} as never

// the flow reads only these three; the rest of IClaimScreenProps is inert here
const props = { claimLinkData, onCustom: jest.fn(), setTransactionHash: jest.fn() } as unknown as React.ComponentProps<
    typeof BankFlowManager
>

const renderFlow = () =>
    render(
        <IntlWrapper>
            <BankFlowManager {...props} />
        </IntlWrapper>
    )

describe('BankFlowManager — bank-restricted residence', () => {
    beforeEach(() => {
        mockPaperworkEntryRoute.mockReset().mockResolvedValue('/verify')
        mockPush.mockClear()
        mockRestrictions = { banking: false, card: false }
        mockGateKind = { kind: 'needs-identity' }
    })

    it('starts verification when the residence can hold a bank rail', async () => {
        renderFlow()
        await act(async () => {
            fireEvent.click(screen.getByTestId('submit-bank-form'))
        })
        expect(mockPaperworkEntryRoute).toHaveBeenCalled()
        expect(mockPush).toHaveBeenCalledWith('/verify')
    })

    it('never opens the SDK for a residence no bank provider onboards', async () => {
        mockRestrictions = { banking: true, card: false }
        renderFlow()
        await act(async () => {
            fireEvent.click(screen.getByTestId('submit-bank-form'))
        })
        expect(mockPaperworkEntryRoute).not.toHaveBeenCalled()
        expect(mockPush).not.toHaveBeenCalled()
        expect(screen.getByText('Not available in this country')).toBeInTheDocument()
    })

    it('routes uk_resident_blocked claimers to the UK region-unavailable modal variant', async () => {
        mockRestrictions = { banking: true, card: false }
        mockGateKind = { kind: 'blocked-rejection', reason: { code: 'uk_resident_blocked' } }
        renderFlow()
        await act(async () => {
            fireEvent.click(screen.getByTestId('submit-bank-form'))
        })
        expect(screen.getByText('Not available for UK residents')).toBeInTheDocument()
        expect(screen.queryByText('Not available in this country')).not.toBeInTheDocument()
    })
})
