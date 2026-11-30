/**
 * The card drawer names the card issuer only under review. While the card only gets ready it says what the
 * account drawers say for that state (design.md, a method or an account).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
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
    ['getting_ready', 'Our provider is setting this up. Nothing to do for now.'],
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

// Release 171 review round 2 (finding 5): a card wait of over a week escalates, as the account drawers do
describe('a card wait escalates after a week', () => {
    const DAY = 24 * 60 * 60 * 1000
    const renderWait = (word: 'getting_ready' | 'under_review', daysAgo: number) => {
        const onContactSupport = jest.fn()
        renderWithIntl(
            <CardDrawer
                open
                onClose={jest.fn()}
                word={word}
                providerId="third-national"
                since={new Date(Date.now() - daysAgo * DAY).toISOString()}
                onLimits={jest.fn()}
                onContactSupport={onContactSupport}
            />
        )
        return { drawer: screen.getByTestId('verification-card-drawer'), onContactSupport }
    }

    it('under review on day 6 keeps the card issuer line and offers no support', () => {
        const { drawer } = renderWait('under_review', 6)
        expect(drawer).toHaveTextContent(messages.verification.drawers.cardReviewing)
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
})
