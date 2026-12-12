import React from 'react'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { KycVerificationInProgressModal } from '../KycVerificationInProgressModal'

jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: jest.fn() }),
}))
jest.mock('@/hooks/useBridgeProviderId', () => ({
    useBridgeProviderId: () => 'bridge',
}))

describe('KycVerificationInProgressModal — verifying phase copy', () => {
    it('shows Document received without a 1–3 business days promise for provider document requests', () => {
        renderWithIntl(
            <KycVerificationInProgressModal isOpen onClose={jest.fn()} phase="verifying" isProviderRequest />
        )
        expect(screen.getByText(messages.kyc.progress.documentReceivedTitle)).toBeInTheDocument()
        expect(screen.getByText(messages.kyc.progress.documentReceivedDescription)).toBeInTheDocument()
        expect(screen.queryByText(messages.kyc.progress.verifyingTitle)).not.toBeInTheDocument()
        expect(screen.queryByText(/1–3 business days/i)).not.toBeInTheDocument()
    })

    it('keeps Checking ID for initial identity verification', () => {
        renderWithIntl(<KycVerificationInProgressModal isOpen onClose={jest.fn()} phase="verifying" />)
        expect(screen.getByText(messages.kyc.progress.verifyingTitle)).toBeInTheDocument()
    })
})
