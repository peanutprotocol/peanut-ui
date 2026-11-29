/**
 * A held account that was closed opens its own drawer: the Closed pill, the sentence that tells the user to stop
 * sharing the details, and "Contact support" (design.md, a method or an account).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { AccountDrawer, isAccountDrawerWord } from '../components/AccountDrawer'

jest.mock('@/components/Provider/ProviderRow', () => ({ ProviderRow: () => null }))

it('accepts a closed account', () => {
    expect(isAccountDrawerWord('closed')).toBe(true)
})

it('a closed account says so and offers Contact support', () => {
    const onContactSupport = jest.fn()
    renderWithIntl(
        <AccountDrawer
            open
            onClose={jest.fn()}
            title="USD account"
            word="closed"
            providerId="bridge"
            addressStep={false}
            onStep={jest.fn()}
            onOtherWays={jest.fn()}
            onContactSupport={onContactSupport}
        />
    )
    const drawer = screen.getByTestId('verification-account-drawer')
    expect(drawer).toHaveTextContent(messages.verification.status.closed)
    expect(drawer).toHaveTextContent(messages.depositAccounts.details.revokedBody)
    expect(screen.queryByText(messages.verification.drawers.otherWays)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.common.contactSupport }))
    expect(onContactSupport).toHaveBeenCalled()
})
