/**
 * The card drawer names the card issuer only under review. While the card only gets ready it says what the
 * account drawers say for that state (design.md, a method or an account).
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { StatusWord } from '@/features/kyc-features/report'
import { CardDrawer } from '../components/CardDrawer'

jest.mock('@/components/Provider/ProviderRow', () => ({ ProviderRow: () => null }))

const render = (word: StatusWord | null) =>
    renderWithIntl(
        <CardDrawer
            open
            onClose={jest.fn()}
            word={word}
            providerId="third-national"
            onLimits={jest.fn()}
            onContactSupport={jest.fn()}
        />
    )

it.each([
    ['under_review', 'The card issuer is reviewing the request. Nothing to do for now.'],
    ['getting_ready', 'Our payment partner is setting this up. Nothing to do for now.'],
    ['not_approved', 'The card issuer did not approve this.'],
    ['available', 'Pay in shops and online with the card.'],
] as const)('%s: %s', (word, body) => {
    render(word)
    expect(screen.getByTestId('verification-card-drawer')).toHaveTextContent(body)
})

it('offers the limits only while the card neither waits nor was refused', () => {
    render('getting_ready')
    expect(screen.queryByRole('button', { name: 'Limits' })).toBeNull()
})
