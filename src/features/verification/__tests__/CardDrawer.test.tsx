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

const render = (word: StatusWord | null, onStep = jest.fn()) =>
    renderWithIntl(
        <CardDrawer
            open
            onClose={jest.fn()}
            word={word}
            providerId="third-national"
            onContactSupport={jest.fn()}
            onStep={onStep}
        />
    )

it.each([
    ['under_review', 'The card issuer is reviewing the request. Nothing to do for now.'],
    ['getting_ready', 'Our provider is setting this up. Nothing to do for now.'],
    ['not_approved', 'The card issuer did not approve this.'],
    ['available', 'Pay in shops and online with the card.'],
    // TASK-26372: closed for the document, the texts of the card page
    ['not_available', 'To open a card, use a residence permit or ID card issued where you live.'],
] as const)('%s: %s', (word, body) => {
    render(word)
    expect(screen.getByTestId('verification-card-drawer')).toHaveTextContent(body)
})

// nothing leads to the old "Payment limits" page (Aleks, 30 Nov 2026)
it.each(['available', 'getting_ready', 'under_review', 'not_approved'] as const)('%s: no Limits link', (word) => {
    render(word)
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
                onContactSupport={onContactSupport}
                onStep={jest.fn()}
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
        const gotIt = screen.getByRole('button', { name: messages.common.gotIt })
        // the support link is the tertiary under the button (design.md, tertiary CTA)
        expect(gotIt.compareDocumentPosition(screen.getByText(messages.verification.late.messageUs))).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING
        )
    })
})

it('not_available: Got it closes the drawer, a link opens the card page, and support is not offered', () => {
    const onStep = jest.fn()
    render('not_available', onStep)
    fireEvent.click(screen.getByRole('button', { name: /^Open a card with a local\sID$/ }))
    expect(onStep).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: messages.common.gotIt })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: messages.common.contactSupport })).toBeNull()
})

// Neon review of Release 171: a KYC email or push for the card opened "Action needed" with the card's
// generic copy and only "Got it"
it('action_needed: says a step is needed and Continue leads to it', () => {
    const onStep = jest.fn()
    render('action_needed', onStep)
    expect(screen.getByTestId('verification-card-drawer')).toHaveTextContent(messages.verification.drawers.cardStepBody)
    expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onStep).toHaveBeenCalled()
})
