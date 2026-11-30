/**
 * A held account that was closed opens its own drawer: the Closed pill and "Contact support" (design.md, a method or
 * an account).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { AccountDrawer, isAccountDrawerWord } from '../components/AccountDrawer'

jest.mock('@/components/Provider/ProviderRow', () => ({ ProviderRow: () => null }))

it('accepts a closed account', () => {
    expect(isAccountDrawerWord('closed')).toBe(true)
})

it('a closed account reads Closed and offers Contact support', () => {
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
    expect(screen.queryByText(messages.verification.drawers.otherWays)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.common.contactSupport }))
    expect(onContactSupport).toHaveBeenCalled()
})

it('the Bridge postal code reads Action needed, says why, and its button is the correction', () => {
    const onStep = jest.fn()
    renderWithIntl(
        <AccountDrawer
            open
            onClose={jest.fn()}
            title="USD account"
            word="action_needed"
            providerId="bridge"
            addressStep={false}
            postalStep
            onStep={onStep}
            onOtherWays={jest.fn()}
            onContactSupport={jest.fn()}
        />
    )
    const drawer = screen.getByTestId('verification-account-drawer')
    expect(drawer).toHaveTextContent(messages.kyc.actionNeeded)
    // the pill and the button name the step; a sentence here would break the screen's word budget
    expect(drawer).not.toHaveTextContent(messages.identity.reasons.invalid_bank_postal_code)
    fireEvent.click(screen.getByRole('button', { name: messages.depositAccounts.postalCorrection.title }))
    expect(onStep).toHaveBeenCalled()
})

describe('a wait escalates after a week (Release 171 UX audit R3, as production did)', () => {
    const DAY = 24 * 60 * 60 * 1000
    const renderWait = (word: 'getting_ready' | 'under_review', daysAgo: number) => {
        const onContactSupport = jest.fn()
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="ARS"
                word={word}
                providerId="manteca-ar"
                addressStep={false}
                since={new Date(Date.now() - daysAgo * DAY).toISOString()}
                onStep={jest.fn()}
                onOtherWays={jest.fn()}
                onContactSupport={onContactSupport}
            />
        )
        return { drawer: screen.getByTestId('verification-account-drawer'), onContactSupport }
    }

    it.each([
        ['getting_ready', messages.verification.drawers.settingUp],
        ['under_review', messages.verification.drawers.reviewing],
    ] as const)('%s on day 6 says there is nothing to do and offers no support', (word, line) => {
        const { drawer } = renderWait(word, 6)
        expect(drawer).toHaveTextContent(`${line} ${messages.verification.drawers.nothingToDo}`)
        expect(drawer).not.toHaveTextContent(messages.verification.late.body)
        expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
    })

    it.each([
        ['getting_ready', messages.verification.drawers.settingUp],
        ['under_review', messages.verification.drawers.reviewing],
    ] as const)('%s on day 8 says it is late and links to support', (word, line) => {
        const { drawer, onContactSupport } = renderWait(word, 8)
        expect(drawer).toHaveTextContent(`${line} ${messages.verification.late.body}`)
        expect(drawer).not.toHaveTextContent(messages.verification.drawers.nothingToDo)
        fireEvent.click(screen.getByText(messages.verification.late.messageUs))
        expect(onContactSupport).toHaveBeenCalled()
        expect(screen.getByRole('button', { name: messages.common.gotIt })).toBeInTheDocument()
    })

    it('a wait with no since never escalates', () => {
        renderWithIntl(
            <AccountDrawer
                open
                onClose={jest.fn()}
                title="ARS"
                word="getting_ready"
                providerId="manteca-ar"
                addressStep={false}
                onStep={jest.fn()}
                onOtherWays={jest.fn()}
                onContactSupport={jest.fn()}
            />
        )
        expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
    })
})
