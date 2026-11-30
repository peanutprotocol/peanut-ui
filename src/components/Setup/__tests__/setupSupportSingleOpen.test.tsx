/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { PasskeySupportLine } from '@/components/Setup/redesign/Passkey/PasskeySupportLine'
import { LoginRecoveryDrawer } from '@/components/Setup/Views/LoginRecoveryDrawer'
import { SETUP_SUPPORT_FALLBACK_URL } from '@/components/Setup/useSetupSupportClick'

const mockOpenSupportWithMessage = jest.fn()
let mockModals: { openSupportWithMessage: jest.Mock } | null = null

jest.mock('@/context/ModalsContext', () => ({
    useModalsContextOptional: () => mockModals,
}))

// useNativeAppLinks opens any `a[href^=http][target=_blank]` in the system browser from a
// capture-phase listener and lets the React handler run too, so such an anchor next to the
// in-app SupportDrawer opens support twice on native.
const nativeExternalAnchors = () => document.querySelectorAll('a[href^="http"][target="_blank"]')

describe('setup support links open support once', () => {
    beforeEach(() => {
        mockOpenSupportWithMessage.mockReset()
        mockModals = null
    })

    it('renders the passkey support line as an in-app button when ModalsContext is mounted', () => {
        mockModals = { openSupportWithMessage: mockOpenSupportWithMessage }
        const onSupport = jest.fn()
        renderWithIntl(<PasskeySupportLine onSupport={onSupport} />)

        expect(nativeExternalAnchors()).toHaveLength(0)
        fireEvent.click(screen.getByRole('button', { name: /contact support/i }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledTimes(1)
        expect(onSupport).toHaveBeenCalledTimes(1)
    })

    it('keeps the external support page link when no ModalsContext is mounted', () => {
        renderWithIntl(<PasskeySupportLine onSupport={jest.fn()} />)

        const link = screen.getByRole('link', { name: /contact support/i })
        expect(link).toHaveAttribute('href', SETUP_SUPPORT_FALLBACK_URL)
        expect(link).toHaveAttribute('target', '_blank')
    })

    it('closes the login recovery drawer before the in-app SupportDrawer opens', () => {
        mockModals = { openSupportWithMessage: mockOpenSupportWithMessage }
        const onClose = jest.fn()
        renderWithIntl(<LoginRecoveryDrawer visible onClose={onClose} onRetry={jest.fn()} platform="ios" />)

        fireEvent.click(screen.getByRole('button', { name: 'Still stuck?' }))
        expect(mockOpenSupportWithMessage).toHaveBeenCalledTimes(1)
        expect(onClose).toHaveBeenCalledTimes(1)
    })
})
