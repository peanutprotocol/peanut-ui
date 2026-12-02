/**
 * TASK-25642: Bridge takes a selfie on its own page in place of the proof of
 * address it asks for. The upload stays the step; the selfie is offered under
 * it and opens the hosted check's screen.
 */
/** @jest-environment jsdom */
import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import type { NextAction } from '@/types/capabilities'
import { ADDITIONAL_VERIFICATION_ROUTE } from '@/constants/kyc.consts'
import { InitiateKycModal } from '../InitiateKycModal'

const mockPush = jest.fn()
jest.mock('@/hooks/useResidenceRestrictions', () => ({
    useResidenceRestrictions: () => ({ banking: false, card: false }),
}))
jest.mock('@/hooks/useIdentityVerification', () => ({
    useIdentityVerification: () => ({ isRegionRestricted: false }),
}))
jest.mock('@/hooks/useKycDegraded', () => ({ useKycDegraded: () => false }))
jest.mock('next/navigation', () => ({
    useRouter: () => ({ push: mockPush }),
    usePathname: () => '/add-money/germany/bank',
}))

const upload: NextAction = {
    key: 'sumsub:proof_of_address',
    kind: 'sumsub',
    purpose: 'unlock-bridge',
    levelKey: 'proof_of_address',
}
const selfie: NextAction = {
    key: 'bridge-hosted',
    kind: 'bridge-hosted',
    purpose: 'bridge-hosted-selfie',
    requirementKey: 'selfie_verification',
    currency: 'EUR',
}

const renderModal = (props: Partial<React.ComponentProps<typeof InitiateKycModal>> = {}) =>
    render(
        <IntlWrapper>
            <InitiateKycModal
                visible
                onClose={jest.fn()}
                onVerify={jest.fn()}
                variant="provider_rejection"
                reasonCode="proof_of_address"
                nextAction={upload}
                {...props}
            />
        </IntlWrapper>
    )

beforeEach(() => mockPush.mockClear())

describe('InitiateKycModal — the selfie Bridge takes in place of the proof of address', () => {
    it.each(['page', 'modal'] as const)(
        '%s: the step reads as one more step, and Continue opens the selfie and the upload',
        (presentation) => {
            const onClose = jest.fn()
            const onVerify = jest.fn()
            renderModal({ presentation, onClose, onVerify, nextActions: [upload, selfie] })

            expect(screen.getByRole('heading', { name: 'One more document needed' })).toBeInTheDocument()
            expect(screen.getByText('We need one more step to open this account.')).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Upload document' })).not.toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Take a selfie' })).not.toBeInTheDocument()

            fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
            // the drawer says the user picks one of the two
            expect(screen.getByRole('heading', { name: 'Choose one' })).toBeInTheDocument()
            expect(screen.getByText('A selfie or a proof of address is enough.')).toBeInTheDocument()
            fireEvent.click(screen.getByRole('button', { name: 'Take a selfie' }))
            expect(mockPush).toHaveBeenCalledWith(ADDITIONAL_VERIFICATION_ROUTE)
            expect(onClose).toHaveBeenCalledTimes(presentation === 'modal' ? 1 : 0)
            expect(onVerify).not.toHaveBeenCalled()
        }
    )

    it.each(['page', 'modal'] as const)('%s: the second way starts the upload', (presentation) => {
        const onVerify = jest.fn()
        renderModal({ presentation, onVerify, nextActions: [upload, selfie] })

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
        fireEvent.click(screen.getByRole('button', { name: 'Upload proof of address' }))
        expect(onVerify).toHaveBeenCalledTimes(1)
        expect(mockPush).not.toHaveBeenCalled()
    })

    it('keeps the document request when Bridge takes only the upload', () => {
        renderModal({ presentation: 'page', nextActions: [upload] })

        expect(screen.getByRole('heading', { name: 'One more document needed' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Upload document' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    })

    it('offers no choice beside a step that is not the proof of address', () => {
        const sof: NextAction = {
            key: 'sumsub:source_of_funds',
            kind: 'sumsub',
            purpose: 'unlock-bridge',
            levelKey: 'source_of_funds',
        }
        renderModal({
            presentation: 'page',
            nextAction: sof,
            reasonCode: 'source_of_funds',
            nextActions: [sof, selfie],
        })

        expect(screen.queryByText('We need one more step to open this account.')).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    })
})
