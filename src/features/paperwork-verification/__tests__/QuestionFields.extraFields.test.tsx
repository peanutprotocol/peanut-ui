import { useState } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { PaperworkVerificationField } from '@/app/actions/types/kyc-paperwork-verification.types'
import { QuestionFields } from '../components/QuestionFields'

const DOB_FIELD: PaperworkVerificationField = {
    key: 'dateOfBirth',
    kind: 'text',
    required: true,
    value: null,
}

const FOREIGN_TAX_FIELDS: PaperworkVerificationField[] = [
    { key: 'taxId', kind: 'taxId', required: false, format: null, value: null },
    { key: 'hasForeignTaxRegistration', kind: 'toggle', required: false, value: 'no' },
    { key: 'foreignTaxCountry', kind: 'country', required: false, value: null },
    { key: 'foreignTaxId', kind: 'text', required: false, value: null },
]

function Harness({ fields, initial }: { fields: PaperworkVerificationField[]; initial: Record<string, string> }) {
    const [values, setValues] = useState(initial)
    return (
        <QuestionFields
            fields={fields}
            values={values}
            errors={{}}
            residence="DE"
            sentencesAsHeading={false}
            sentenceSize="s"
            onChange={(key, value) => setValues((current) => ({ ...current, [key]: value }))}
        />
    )
}

describe('QuestionFields — dateOfBirth and conditional foreign tax fields', () => {
    it('renders dateOfBirth with YYYY-MM-DD formatting, placeholder, autoComplete="bday", and maxLength 10', () => {
        renderWithIntl(<Harness fields={[DOB_FIELD]} initial={{ dateOfBirth: '' }} />)

        const input = screen.getByLabelText('Date of birth') as HTMLInputElement
        expect(input).toHaveAttribute('placeholder', 'YYYY-MM-DD')
        expect(input).toHaveAttribute('autocomplete', 'bday')
        expect(input).toHaveAttribute('maxlength', '10')

        fireEvent.change(input, { target: { value: '19920514' } })
        expect(input.value).toBe('1992-05-14')
    })

    it('shows foreignTaxCountry and foreignTaxId only when hasForeignTaxRegistration is yes', () => {
        renderWithIntl(<Harness fields={FOREIGN_TAX_FIELDS} initial={{ hasForeignTaxRegistration: 'no' }} />)

        expect(screen.getByText('Tax resident in another country')).toBeInTheDocument()
        expect(screen.queryByTestId('verify-pick-foreignTaxCountry')).not.toBeInTheDocument()
        expect(screen.queryByTestId('verify-input-foreignTaxId')).not.toBeInTheDocument()

        fireEvent.click(screen.getByTestId('verify-toggle-hasForeignTaxRegistration'))
        expect(screen.getByTestId('verify-pick-foreignTaxCountry')).toBeInTheDocument()
        expect(screen.getByTestId('verify-input-foreignTaxId')).toBeInTheDocument()

        fireEvent.click(screen.getByTestId('verify-toggle-hasForeignTaxRegistration'))
        expect(screen.queryByTestId('verify-pick-foreignTaxCountry')).not.toBeInTheDocument()
        expect(screen.queryByTestId('verify-input-foreignTaxId')).not.toBeInTheDocument()
    })
})
