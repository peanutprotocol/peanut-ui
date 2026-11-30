/**
 * Home's postal code card: the account, why, and the correction's button under the test id Home gave it on dev.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { PostalStepCard } from '../components/PostalStepCard'

it('names the account, says why, and its button opens the correction', () => {
    const onCorrect = jest.fn()
    renderWithIntl(<PostalStepCard account={{ currency: 'USD', transfer: false }} onCorrect={onCorrect} />)
    expect(screen.getByText('USD account')).toBeInTheDocument()
    expect(screen.getByText(messages.identity.reasons.invalid_bank_postal_code)).toBeInTheDocument()
    const button = screen.getByTestId('home-correct-bank-postal-code')
    expect(button).toHaveTextContent(messages.depositAccounts.postalCorrection.title)
    fireEvent.click(button)
    expect(onCorrect).toHaveBeenCalled()
})
