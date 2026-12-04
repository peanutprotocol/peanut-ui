/**
 * TASK-25694: "Set up bank accounts" is where a verified user accepts Bridge's terms before the
 * customer exists: Bridge's sentence, each document its own link for the user's region, "Accept".
 * TASK-25708 B2: a bank account picked at signup starts on arrival, unless the terms are owed.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { useBankTermsToAccept } from '@/hooks/useBridgeTermsToAccept'
import { useKycFeatureActivation } from '../useKycFeatureActivation'
import { KycFeatureActivationGate } from '../KycFeatureActivationGate'

jest.mock('../useKycFeatureActivation', () => ({ useKycFeatureActivation: jest.fn() }))
jest.mock('@/hooks/useBridgeTermsToAccept', () => ({ useBankTermsToAccept: jest.fn() }))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('@/hooks/useSafeBack', () => ({ useSafeBack: () => jest.fn() }))
jest.mock('@/context/ModalsContext', () => ({ useModalsContextOptional: () => ({ setIsSupportModalOpen: jest.fn() }) }))
jest.mock('@/components/Global/PeanutMascot', () => ({ __esModule: true, default: () => null }))

const EEA = {
    terms: 'https://www.bridge.xyz/legal/eea-user-terms/bridge-building-s-a',
    privacy: 'https://www.bridge.xyz/legal/eea-privacy-policy/bridge-building-s-a',
}
const activate = jest.fn()

function gate(feature: 'bank' | 'card' = 'bank', startOnArrival = false) {
    jest.mocked(useKycFeatureActivation).mockReturnValue({
        allowed: false,
        userReady: true,
        selectedStatus: undefined,
        result: null,
        isLoading: false,
        arsProvisioning: false,
        activate,
    } as unknown as ReturnType<typeof useKycFeatureActivation>)
    renderWithIntl(
        <KycFeatureActivationGate feature={feature} startOnArrival={startOnArrival}>
            <div>claim</div>
        </KycFeatureActivationGate>
    )
}

beforeEach(() => jest.clearAllMocks())

it("shows Bridge's sentence with each document linked for the region, and Accept records it", () => {
    jest.mocked(useBankTermsToAccept).mockReturnValue(EEA)
    gate()

    expect(screen.getByText(messages.kyc.paperworkVerification.activation.title.bank)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', EEA.terms)
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', EEA.privacy)
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('target', '_blank')
    expect(screen.getByText(/By clicking "Accept", you agree to Bridge's/)).toBeInTheDocument()
    expect(screen.queryByText(messages.kyc.paperworkVerification.activation.description)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Accept' }))
    expect(activate).toHaveBeenCalledWith({ acceptBridgeTerms: true })
})

it('owed terms hold a start on arrival: the tap is the acceptance', () => {
    jest.mocked(useBankTermsToAccept).mockReturnValue(EEA)
    gate('bank', true)
    expect(jest.mocked(useKycFeatureActivation).mock.calls[0][1]).toMatchObject({ startOnArrival: false })
})

it('without terms to accept, the screen sets up as before and a signup pick starts on arrival', () => {
    jest.mocked(useBankTermsToAccept).mockReturnValue(null)
    gate('bank', true)

    expect(jest.mocked(useKycFeatureActivation).mock.calls[0][1]).toMatchObject({ startOnArrival: true })
    expect(screen.getByText(messages.kyc.paperworkVerification.activation.description)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.kyc.paperworkVerification.activation.cta.bank }))
    expect(activate).toHaveBeenCalledWith(undefined)
})

it('another feature never asks for Bridge terms', () => {
    jest.mocked(useBankTermsToAccept).mockReturnValue(EEA)
    gate('card')

    expect(screen.queryByRole('link', { name: 'Terms of Service' })).toBeNull()
    expect(
        screen.getByRole('button', { name: messages.kyc.paperworkVerification.activation.cta.card })
    ).toBeInTheDocument()
})
