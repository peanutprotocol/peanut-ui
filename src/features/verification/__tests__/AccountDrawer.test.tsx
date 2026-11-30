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

const stepDrawer = (reasonCode: string | undefined, onStep = jest.fn()) =>
    renderWithIntl(
        <AccountDrawer
            open
            onClose={jest.fn()}
            title="ARS account"
            word="action_needed"
            providerId="manteca-ar"
            addressStep={false}
            reasonCode={reasonCode}
            onStep={onStep}
            onOtherWays={jest.fn()}
            onContactSupport={jest.fn()}
        />
    )

it.each([
    ['tax_identification_number', messages.identity.reasons.tax_identification_number],
    ['tax_id_unresolved', messages.identity.reasons.tax_id_unresolved],
    ['requirements_missing', messages.identity.reasons.requirements_missing],
    ['id_expired', messages.identity.reasons.id_expired],
])('a step the provider names (%s) reads its line, and Continue starts the step', (reasonCode, line) => {
    const onStep = jest.fn()
    stepDrawer(reasonCode, onStep)
    expect(screen.getByTestId('verification-account-drawer')).toHaveTextContent(line)
    fireEvent.click(screen.getByRole('button', { name: messages.verification.drawers.stepCta }))
    expect(onStep).toHaveBeenCalled()
})

it('a step the app has no line for keeps the pill and Continue only', () => {
    const onStep = jest.fn()
    stepDrawer('document_rejected', onStep)
    const drawer = screen.getByTestId('verification-account-drawer')
    expect(drawer).toHaveTextContent(messages.kyc.actionNeeded)
    expect(drawer.querySelector('p')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: messages.verification.drawers.stepCta }))
    expect(onStep).toHaveBeenCalled()
})
