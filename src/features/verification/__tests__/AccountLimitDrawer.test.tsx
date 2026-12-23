/**
 * The "?" beside "My bank accounts": the tooltip alone says whose name the accounts carry, for every
 * account of the list.
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { AccountLimitDrawer } from '../components/AccountLimitDrawer'

const copy = messages.verification.drawers
const open = (holders: { user: string[]; provider: string[] }, limit = 2) =>
    renderWithIntl(
        <AccountLimitDrawer open onClose={jest.fn()} onContactSupport={jest.fn()} holders={holders} limit={limit} />
    )

describe('AccountLimitDrawer', () => {
    it('says what the accounts are, lists them by whose name they carry, and ends on the limit', () => {
        open({ user: ['USD', 'EUR', 'MXN', 'COP'], provider: ['GBP'] })
        const drawer = screen.getByTestId('verification-limit-drawer')
        expect(drawer).toHaveTextContent(copy.myAccountsBody)
        expect(drawer).toHaveTextContent('In your name: USD, EUR, MXN, COP.')
        expect(drawer).toHaveTextContent('Held for you in our provider’s name: GBP.')
        expect(drawer).toHaveTextContent('You can have 2 bank accounts.')
    })

    it('states the limit the API gives, not a fixed number', () => {
        open({ user: ['USD'], provider: [] }, 1)
        expect(screen.getByTestId('verification-limit-drawer')).toHaveTextContent('You can have 1 bank account.')
    })

    it('lists only the kind the user is offered', () => {
        open({ user: ['USD', 'EUR'], provider: [] })
        expect(screen.getByTestId('verification-limit-holders')).toHaveTextContent('In your name: USD, EUR.')
        expect(screen.getByTestId('verification-limit-holders')).not.toHaveTextContent('Held for you')
    })
})
