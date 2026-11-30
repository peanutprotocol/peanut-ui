/**
 * The "?" beside "My bank accounts": the tooltip alone says whose name the accounts carry. It lists the
 * user's open accounts by name, and says nothing about an account it has no name for.
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { AccountLimitDrawer } from '../components/AccountLimitDrawer'

const copy = messages.verification.drawers
const open = (holders: { user: string[]; provider: string[] }) =>
    renderWithIntl(<AccountLimitDrawer open onClose={jest.fn()} onContactSupport={jest.fn()} holders={holders} />)

describe('AccountLimitDrawer', () => {
    it('explains the two kinds of account, lists the open ones by name, and ends on the limit', () => {
        open({ user: ['USD', 'EUR'], provider: ['GBP'] })
        const drawer = screen.getByTestId('verification-limit-drawer')
        expect(drawer).toHaveTextContent(copy.myAccountsBody)
        expect(drawer).toHaveTextContent(copy.holdersBody)
        expect(drawer).toHaveTextContent('In your name: USD, EUR.')
        expect(drawer).toHaveTextContent('Held for you: GBP.')
        expect(drawer).toHaveTextContent(copy.limitBody)
    })

    it('lists only the kind the user has', () => {
        open({ user: ['USD'], provider: [] })
        expect(screen.getByTestId('verification-limit-holders')).toHaveTextContent('In your name: USD.')
        expect(screen.getByTestId('verification-limit-holders')).not.toHaveTextContent('Held for you')
    })

    it('shows no list while no open account has a known name', () => {
        open({ user: [], provider: [] })
        expect(screen.queryByTestId('verification-limit-holders')).toBeNull()
        expect(screen.getByTestId('verification-limit-drawer')).toHaveTextContent(copy.holdersBody)
    })
})
