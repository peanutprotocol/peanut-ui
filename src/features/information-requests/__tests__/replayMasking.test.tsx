/**
 * The request screens in session replays and the session-review transcripts read from them
 * (`utils/replay-privacy.ts`): the approved question, the file names and the typed answers are masked
 * whole (`ph-mask`), and a tap on a row that shows them is sent without its text (`ph-sensitive`). Our
 * own headings stay readable. Made-up data only.
 */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { InformationRequestItem } from '@/services/information-requests.types'
import { AnswerPicker } from '@/features/paperwork-verification/components/AnswerPicker'
import { RequestItemScreen } from '../components/RequestItemScreen'
import { RequestSendScreen } from '../components/RequestSendScreen'

jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

const QUESTION = 'Is Rua Inventada 12 still your home address?'
const ITEMS: InformationRequestItem[] = [
    { id: 'funds', template: 'source_of_funds', question: QUESTION, answerKinds: ['text', 'document'] },
]
const statement = new File(['%PDF'], 'statement-ana-perez.pdf', { type: 'application/pdf' })

it('masks the question and the picked file, and keeps our heading readable', () => {
    renderWithIntl(
        <RequestItemScreen
            item={ITEMS[0]}
            index={0}
            count={1}
            text="From my sister"
            files={[statement]}
            fileError={null}
            onText={jest.fn()}
            onAddFiles={jest.fn()}
            onRemoveFile={jest.fn()}
            onBack={jest.fn()}
            onContinue={jest.fn()}
        />
    )
    expect(screen.getByText(QUESTION)).toHaveClass('ph-mask')
    expect(screen.getByText('statement-ana-perez.pdf').closest('.ph-mask.ph-sensitive')).not.toBeNull()
    expect(screen.getByText('Source of funds').closest('.ph-mask')).toBeNull()
})

it('masks the answers on the send step, and sends a tap on their row without text', () => {
    renderWithIntl(
        <RequestSendScreen
            items={ITEMS}
            texts={{ funds: 'From my sister' }}
            files={{ funds: [statement] }}
            status={{ kind: 'ready' }}
            busy={false}
            onEdit={jest.fn()}
            onBack={jest.fn()}
            onSend={jest.fn()}
            onCheckAgain={jest.fn()}
        />
    )
    const answer = screen.getByText('From my sister, statement-ana-perez.pdf')
    expect(answer).toHaveClass('ph-mask')
    expect(answer.closest('.ph-sensitive')).not.toBeNull()
    expect(screen.getByText('Source of funds').closest('.ph-mask')).toBeNull()
})

it('marks AnswerPicker drawer content with ph-mask and ph-sensitive', () => {
    renderWithIntl(
        <AnswerPicker
            field={{
                key: 'sourceOfFunds',
                kind: 'choice',
                required: true,
                options: ['salary'],
                value: null,
            }}
            value=""
            onChange={jest.fn()}
        />
    )
    fireEvent.click(screen.getByTestId('verify-pick-sourceOfFunds'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveClass('ph-mask', 'ph-sensitive')
})
