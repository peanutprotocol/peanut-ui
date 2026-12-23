/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import type { IdentityVerification } from '@/types/capabilities'
import { KycFailedModal } from '../KycFailedModal'

const mockSetIsSupportModalOpen = jest.fn()
const mockOpenSupport = jest.fn()
jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => ({ openSupportWithMessage: jest.fn() }),
    useModalsContext: () => ({
        setIsSupportModalOpen: mockSetIsSupportModalOpen,
        openSupportWithMessage: mockOpenSupport,
    }),
}))
let mockIdentity: IdentityVerification = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
jest.mock('@/hooks/useIdentityVerification', () => ({ useIdentityVerification: () => ({ identity: mockIdentity }) }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: { user: { userId: 'user-a' } } }) }))

beforeEach(() => {
    mockIdentity = { status: 'failed', canRetry: false, rejectLabels: ['FORGERY'] }
    mockSetIsSupportModalOpen.mockClear()
    mockOpenSupport.mockClear()
})

const renderModal = (props: Partial<React.ComponentProps<typeof KycFailedModal>> = {}) =>
    render(<KycFailedModal visible onClose={jest.fn()} onRetry={jest.fn()} {...props} />, { wrapper: IntlWrapper })

describe('KycFailedModal', () => {
    it('offers a retry when the rejection can be answered', () => {
        renderModal({ rejectType: 'RETRY' })

        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Contact support' })).not.toBeInTheDocument()
    })

    // A caller that holds no Sumsub reject fields — the unlock-payments
    // surface — states terminality itself. Without this it offered a retry
    // that could never succeed.
    it('sends the user to support when the caller states the rejection is terminal', () => {
        renderModal({ isTerminal: true })

        expect(screen.getByRole('button', { name: 'Contact support' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
        expect(screen.getByText('Your account needs a review')).toBeInTheDocument()
        expect(
            screen.getByText(
                'Your account must be reviewed before you can verify again. Your funds stay in your account.'
            )
        ).toBeInTheDocument()
    })

    it('lets the user close a terminal rejection without restarting verification', () => {
        const onClose = jest.fn()
        const onRetry = jest.fn()
        renderModal({ isTerminal: true, onClose, onRetry })

        // no Close link: the drawer closes by a tap outside, a swipe or, as here, Escape
        expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })

        expect(onClose).toHaveBeenCalledTimes(1)
        expect(onRetry).not.toHaveBeenCalled()
        expect(mockSetIsSupportModalOpen).not.toHaveBeenCalled()

        // support opens prefilled by the one rule, as on every other screen of a final rejection
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport.mock.calls[0][0]).toContain('My ID check didn’t go through')
        expect(mockOpenSupport.mock.calls[0][0]).not.toMatch(/FORGERY/)
    })

    // TASK-25133 item 8: Manteca add money and the Sumsub gate open this drawer on a final rejection
    it('a final duplicate reads the one rule: its title, its message and support prefilled for it', () => {
        mockIdentity = {
            status: 'failed',
            canRetry: false,
            rejectType: 'FINAL',
            rejectLabels: ['DUPLICATE', 'REGULATIONS_VIOLATIONS'],
            reason: { code: 'duplicate_account', userMessage: 'On another account.' },
        }
        renderModal({ isTerminal: true })

        expect(screen.getByText('Duplicate account')).toBeInTheDocument()
        // the callout links "message support", so the line spans two elements
        expect(screen.getByRole('dialog')).toHaveTextContent(
            'This ID is on another Peanut account, and each person can have one. Log in there. If you deleted that account or lost access, message support.'
        )
        expect(screen.queryByText('Your account needs a review')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Contact support' }))
        expect(mockOpenSupport.mock.calls[0][0]).toContain('my documents are already on another Peanut account')
    })

    it('a retry is untouched by a duplicate on the profile', () => {
        mockIdentity = { status: 'failed', canRetry: false, rejectLabels: ['DUPLICATE'] }
        renderModal({ rejectType: 'RETRY' })
        expect(screen.queryByText('Duplicate account')).toBeNull()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })
})
