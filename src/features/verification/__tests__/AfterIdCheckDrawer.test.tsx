/**
 * The "after the ID check" drawer while the sent check is in review: a week after the documents were sent it
 * carries the Verification screen's late notice (Release 171 review round 2, finding 5).
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import messages from '@/i18n/app/messages/en.json'
import { AfterIdCheckDrawer } from '../components/AfterIdCheckDrawer'

const DAY = 24 * 60 * 60 * 1000
const renderWait = (submittedDaysAgo: number | null, documentsRefused = false) => {
    const onContactSupport = jest.fn()
    renderWithIntl(
        <AfterIdCheckDrawer
            open
            onClose={jest.fn()}
            title="USD account"
            documentsRefused={documentsRefused}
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
    expect(drawer).toHaveTextContent(messages.verification.drawers.afterIdCheck)
    const late = screen.getByTestId('verification-after-id-late')
    expect(late).toHaveTextContent(messages.verification.late.idCheck)
    expect(late).toHaveTextContent(messages.verification.late.body)
    fireEvent.click(screen.getByText(messages.verification.late.messageUs))
    expect(onContactSupport).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: messages.common.gotIt })).toBeInTheDocument()
})

it('in review with no sent date never escalates', () => {
    renderWait(null)
    expect(screen.queryByTestId('verification-after-id-late')).toBeNull()
})
