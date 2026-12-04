/**
 * TASK-25694: "Set up bank accounts" is where a verified user accepts Bridge's terms before the
 * customer exists: Bridge's sentence, each document its own link for the user's region, "Accept".
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { useKycFeatureActivation } from '../useKycFeatureActivation'
import { KycFeatureActivationGate } from '../KycFeatureActivationGate'

jest.mock('../useKycFeatureActivation', () => ({ useKycFeatureActivation: jest.fn() }))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContextOptional: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

const EEA = {
    terms: 'https://www.bridge.xyz/legal/eea-user-terms/bridge-building-s-a',
    privacy: 'https://www.bridge.xyz/legal/eea-privacy-policy/bridge-building-s-a',
}
const activate = jest.fn()

function gate(feature: 'bank' | 'card', bridgeTerms: typeof EEA | null) {
    jest.mocked(useKycFeatureActivation).mockReturnValue({
        allowed: false,
        userReady: true,
        selectedStatus: undefined,
        result: null,
        isLoading: false,
        arsProvisioning: false,
        activate,
        bridgeTerms,
    } as unknown as ReturnType<typeof useKycFeatureActivation>)
    renderWithIntl(
        <KycFeatureActivationGate feature={feature}>
            <div>claim</div>
        </KycFeatureActivationGate>
    )
}

beforeEach(() => jest.clearAllMocks())

it("shows Bridge's sentence with each document linked for the region, and Accept records it", () => {
    gate('bank', EEA)

    expect(screen.getByText(messages.kyc.paperworkVerification.activation.title.bank)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', EEA.terms)
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', EEA.privacy)
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('target', '_blank')
    expect(screen.getByText(/By clicking "Accept", you agree to Bridge's/)).toBeInTheDocument()
    expect(screen.queryByText(messages.kyc.paperworkVerification.activation.description)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    expect(activate).toHaveBeenCalledWith({ acceptBridgeTerms: true })
})

it('without terms to accept, the screen sets up as before', () => {
    gate('bank', null)

    expect(screen.getByText(messages.kyc.paperworkVerification.activation.description)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.kyc.paperworkVerification.activation.cta.bank }))
    expect(activate).toHaveBeenCalledWith(undefined)
})

it('a refusal or a failure keeps its own words and button', () => {
    jest.mocked(useKycFeatureActivation).mockReturnValue({
        allowed: false,
        userReady: true,
        selectedStatus: undefined,
        result: { kind: 'failed' },
        isLoading: false,
        arsProvisioning: false,
        activate,
        bridgeTerms: EEA,
    } as unknown as ReturnType<typeof useKycFeatureActivation>)
    renderWithIntl(
        <KycFeatureActivationGate feature="bank">
            <div>claim</div>
        </KycFeatureActivationGate>
    )
    expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull()
})
