import { fireEvent, renderHook, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { InformationRequestItem } from '@/services/information-requests.types'
import { RequestItemScreen } from '../components/RequestItemScreen'
import { RequestSendScreen } from '../components/RequestSendScreen'
import { useDeadlineLine } from '../useDeadlineLine'
import { NextIntlClientProvider } from 'next-intl'
import en from '@/i18n/app/messages/en.json'
import type { ReactNode } from 'react'

jest.mock('@/components/Global/NavHeader', () => ({
    __esModule: true,
    default: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

jest.mock('@/features/paperwork-verification/occupations/labels', () => ({
    useOccupationLabels: () => ({ registered_nurse: 'Registered nurse' }),
    humanizeOccupation: (code: string) => code.replace(/_/g, ' '),
}))

const TAX_DOC_ITEM: InformationRequestItem = {
    id: 'tax',
    template: 'tax_id',
    question: 'Enter your tax number and attach your tax letter.',
    answerKinds: ['fields', 'document'],
    fields: [
        { key: 'taxId', kind: 'taxId', required: true, format: null, value: null },
        { key: 'hasForeignTaxRegistration', kind: 'toggle', required: false, value: 'no' },
        { key: 'foreignTaxCountry', kind: 'country', required: false, value: null },
        { key: 'foreignTaxId', kind: 'text', required: false, value: null },
    ],
}

const SOF_ITEM: InformationRequestItem = {
    id: 'sof',
    template: 'source_of_funds',
    question: 'Select your source of funds.',
    answerKinds: ['fields'],
    fields: [
        {
            key: 'sourceOfFunds',
            kind: 'choice',
            required: true,
            options: ['salary', 'savings'],
            value: null,
        },
        {
            key: 'occupation',
            kind: 'occupation',
            required: true,
            options: ['registered_nurse'],
            value: null,
        },
    ],
}

describe('RequestItemScreen with structured fields', () => {
    it('renders QuestionFields inside ph-sensitive alongside DocumentPicker and enforces itemAnswered', () => {
        const onField = jest.fn()
        const file = new File(['%PDF'], 'tax-letter.pdf', { type: 'application/pdf' })
        const { rerender } = renderWithIntl(
            <RequestItemScreen
                item={TAX_DOC_ITEM}
                index={0}
                count={1}
                text=""
                files={[]}
                fileError={null}
                residence="DE"
                fieldValues={{ taxId: '', hasForeignTaxRegistration: 'no' }}
                fieldErrors={{ taxId: 'invalid_tax_id' }}
                onText={jest.fn()}
                onField={onField}
                onAddFiles={jest.fn()}
                onRemoveFile={jest.fn()}
                onBack={jest.fn()}
                onContinue={jest.fn()}
            />
        )

        const input = screen.getByTestId('verify-input-taxId')
        expect(input.closest('.ph-sensitive')).not.toBeNull()
        expect(screen.getByTestId('information-request-add-file')).toBeInTheDocument()
        expect(screen.getByText('Check the number. It doesn’t look right.')).toBeInTheDocument()
        expect(screen.getByTestId('information-request-continue')).toBeDisabled()

        fireEvent.change(input, { target: { value: '123456789' } })
        expect(onField).toHaveBeenCalledWith('taxId', '123456789')

        rerender(
            <RequestItemScreen
                item={TAX_DOC_ITEM}
                index={0}
                count={1}
                text=""
                files={[file]}
                fileError={null}
                residence="DE"
                fieldValues={{ taxId: '123456789', hasForeignTaxRegistration: 'no' }}
                fieldErrors={{}}
                onText={jest.fn()}
                onField={onField}
                onAddFiles={jest.fn()}
                onRemoveFile={jest.fn()}
                onBack={jest.fn()}
                onContinue={jest.fn()}
            />
        )
        expect(screen.getByTestId('information-request-continue')).toBeEnabled()
    })

    it('hides the add-file button once item.maxFiles is reached and displays invalid_date error copy', () => {
        const dobAndDoc: InformationRequestItem = {
            id: 'dob-doc',
            template: 'birth_details',
            question: 'Enter your birth date and upload 2 pages.',
            answerKinds: ['fields', 'document'],
            maxFiles: 2,
            fields: [{ key: 'dateOfBirth', kind: 'text', required: true, value: null }],
        }
        const f1 = new File(['%PDF'], 'p1.pdf', { type: 'application/pdf' })
        const f2 = new File(['%PDF'], 'p2.pdf', { type: 'application/pdf' })
        renderWithIntl(
            <RequestItemScreen
                item={dobAndDoc}
                index={0}
                count={1}
                text=""
                files={[f1, f2]}
                fileError={null}
                fieldValues={{ dateOfBirth: '2020-01-01' }}
                fieldErrors={{ dateOfBirth: 'invalid_date' }}
                onText={jest.fn()}
                onField={jest.fn()}
                onAddFiles={jest.fn()}
                onRemoveFile={jest.fn()}
                onBack={jest.fn()}
                onContinue={jest.fn()}
            />
        )
        expect(screen.queryByTestId('information-request-add-file')).not.toBeInTheDocument()
        expect(screen.getByText('Enter a valid date (YYYY-MM-DD), 18 or older.')).toBeInTheDocument()
        expect(screen.getByTestId('information-request-continue')).toBeDisabled()
    })
})

describe('RequestSendScreen with structured fields', () => {
    it('formats choice, occupation, country, toggle, and file names in summary rows with replay masking', () => {
        const file = new File(['%PDF'], 'tax-letter.pdf', { type: 'application/pdf' })
        renderWithIntl(
            <RequestSendScreen
                items={[SOF_ITEM, TAX_DOC_ITEM]}
                texts={{}}
                files={{ tax: [file] }}
                fields={{
                    sof: { sourceOfFunds: 'salary', occupation: 'registered_nurse' },
                    tax: {
                        taxId: '123456789',
                        hasForeignTaxRegistration: 'yes',
                        foreignTaxCountry: 'FR',
                        foreignTaxId: 'FR-9988',
                    },
                }}
                status={{ kind: 'ready' }}
                busy={false}
                onEdit={jest.fn()}
                onBack={jest.fn()}
                onSend={jest.fn()}
                onCheckAgain={jest.fn()}
            />
        )

        const sofSummary = screen.getByText('My salary, Registered nurse')
        expect(sofSummary).toHaveClass('ph-mask')
        expect(sofSummary.closest('.ph-sensitive')).not.toBeNull()

        const taxSummary = screen.getByText('123456789, Yes, France, FR-9988, tax-letter.pdf')
        expect(taxSummary).toHaveClass('ph-mask')
        expect(taxSummary.closest('.ph-sensitive')).not.toBeNull()
        expect(screen.getByTestId('information-request-send')).toBeEnabled()
    })

    it('formats masked CPF values cleanly', () => {
        const cpfItem: InformationRequestItem = {
            id: 'cpf',
            template: 'tax_id',
            question: 'Tax ID?',
            answerKinds: ['fields'],
            fields: [{ key: 'taxId', kind: 'taxId', required: true, format: 'cpf', masked: true, value: '•••• 1234' }],
        }
        renderWithIntl(
            <RequestSendScreen
                items={[cpfItem]}
                texts={{}}
                files={{}}
                fields={{ cpf: { taxId: '•••• 1234' } }}
                status={{ kind: 'ready' }}
                busy={false}
                onEdit={jest.fn()}
                onBack={jest.fn()}
                onSend={jest.fn()}
                onCheckAgain={jest.fn()}
            />
        )

        expect(screen.getByText('XXX.XXX.X12-34')).toBeInTheDocument()
    })

    it('formats NO_JOB occupation sentinel values using jobNone copy instead of raw status labels', () => {
        const everyStatusWork: InformationRequestItem = {
            id: 'work-all',
            template: 'occupation',
            question: 'Work?',
            answerKinds: ['fields'],
            fields: [
                {
                    key: 'employmentStatus',
                    kind: 'choice',
                    required: true,
                    options: ['employed', 'unemployed', 'student'],
                    value: null,
                },
                {
                    key: 'occupation',
                    kind: 'occupation',
                    required: true,
                    everyStatus: true,
                    options: ['registered_nurse', 'unemployed', 'student'],
                    value: null,
                },
            ],
        }
        const { rerender } = renderWithIntl(
            <RequestSendScreen
                items={[everyStatusWork]}
                texts={{}}
                files={{}}
                fields={{ 'work-all': { employmentStatus: 'unemployed', occupation: 'unemployed' } }}
                status={{ kind: 'ready' }}
                busy={false}
                onEdit={jest.fn()}
                onBack={jest.fn()}
                onSend={jest.fn()}
                onCheckAgain={jest.fn()}
            />
        )
        expect(screen.getByText(/None in the last 5 years/)).toBeInTheDocument()

        rerender(
            <RequestSendScreen
                items={[everyStatusWork]}
                texts={{}}
                files={{}}
                fields={{ 'work-all': { employmentStatus: 'student', occupation: 'student' } }}
                status={{ kind: 'ready' }}
                busy={false}
                onEdit={jest.fn()}
                onBack={jest.fn()}
                onSend={jest.fn()}
                onCheckAgain={jest.fn()}
            />
        )
        expect(screen.getByText(/Not decided yet/)).toBeInTheDocument()
    })
})

describe('useDeadlineLine', () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <NextIntlClientProvider locale="en" messages={en}>
            {children}
        </NextIntlClientProvider>
    )

    it('returns null when deadline is null', () => {
        const { result } = renderHook(() => useDeadlineLine({ deadline: null, onExpiry: 'close_request' }), { wrapper })
        expect(result.current).toBeNull()
    })
})
