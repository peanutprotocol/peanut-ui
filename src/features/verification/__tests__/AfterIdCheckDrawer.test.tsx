/**
 * The "after the ID check" drawer while the sent check is in review: a week after the documents were sent it
 * says the review is late and links to support (Release 171 review round 2, finding 5).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { AfterIdCheckDrawer } from '../components/AfterIdCheckDrawer'

const DAY = 24 * 60 * 60 * 1000
const renderWait = (submittedDaysAgo: number | null, refusedLine?: string) => {
    const onContactSupport = jest.fn()
    renderWithIntl(
        <AfterIdCheckDrawer
            open
            onClose={jest.fn()}
            title="USD account"
            refusedLine={refusedLine}
            onContactSupport={onContactSupport}
            idCheck="wait"
            onIdCheck={jest.fn()}
            submittedAt={
                submittedDaysAgo === null ? undefined : new Date(Date.now() - submittedDaysAgo * DAY).toISOString()
            }
        />
    )
    return { drawer: screen.getByTestId('verification-after-id-drawer'), onContactSupport }
}

it('in review for 6 days: nothing to do, no support', () => {
    const { drawer } = renderWait(6)
    expect(drawer).toHaveTextContent(messages.verification.screen.inReview)
    expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
})

it('in review for 8 days: says it is late and links to support', () => {
    const { drawer, onContactSupport } = renderWait(8)
    expect(drawer).not.toHaveTextContent(messages.verification.screen.inReview)
    expect(drawer).toHaveTextContent(
        `${messages.home.gettingStarted.documentsInReview}. ${messages.verification.late.body}`
    )
    fireEvent.click(screen.getByText(messages.verification.late.messageUs))
    expect(onContactSupport).toHaveBeenCalled()
    const gotIt = screen.getByRole('button', { name: messages.common.gotIt })
    // the support link is the tertiary under the button (design.md, tertiary CTA)
    expect(gotIt.compareDocumentPosition(screen.getByText(messages.verification.late.messageUs))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
    )
})

it('in review with no sent date never escalates', () => {
    renderWait(null)
    expect(screen.queryByText(messages.verification.late.messageUs)).toBeNull()
})

it('a final refusal says its own line and never reads late', () => {
    const { drawer } = renderWait(8, messages.verification.drawers.afterIdRefused)
    expect(drawer).toHaveTextContent(messages.verification.drawers.afterIdRefused)
    expect(drawer).not.toHaveTextContent(messages.verification.late.body)
    // the late link reads "Contact support" too: the only one is the refusal's own button
    expect(screen.getAllByText(messages.common.contactSupport)).toHaveLength(1)
    expect(screen.getByRole('button', { name: messages.common.contactSupport })).toBeInTheDocument()
})
