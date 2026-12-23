import { fireEvent, render, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import type { CaptureResult } from 'posthog-js'
import type { PaperworkVerificationField } from '@/app/actions/types/kyc-paperwork-verification.types'
import { maskReplayAttribute, maskReplayTextIn } from '@/utils/replay-privacy'
import { redactAutocapture } from '@/utils/posthog-autocapture'
import { AnswerPicker, SentencePill } from '../components/AnswerPicker'

it.each([
    ['yes', 'On behalf of others'],
    ['no', 'Only for myself'],
    ['no', '不代他人转账'],
    ['yes', '会代他人转账'],
])('removes the starting inset for the standalone intermediary pill (%s)', (value, shown) => {
    const field: PaperworkVerificationField = {
        key: 'actingAsIntermediary',
        kind: 'choice',
        required: true,
        value,
    }
    render(
        <>
            <SentencePill field={field} value={value} shown={shown} title="Who you send money for" />
            <SentencePill
                field={{ ...field, key: 'annualSalary' }}
                value="25k_50k"
                shown="$25,000–$49,999"
                title="Income"
            />
        </>
    )
    expect(screen.getByRole('button', { name: `Who you send money for: ${shown}` })).toHaveClass('mx-0', 'max-w-full')
    expect(screen.getAllByTitle(shown)[0]).not.toHaveClass('truncate')
    expect(screen.getByRole('button', { name: 'Income: $25,000–$49,999' })).not.toHaveClass('ms-0')
})

describe('SentencePill typed-place privacy', () => {
    const city = 'Kleindorf'
    const field: PaperworkVerificationField = {
        key: 'cityOfBirth',
        kind: 'place',
        required: true,
        value: null,
        countryField: 'countryOfBirth',
    }

    it('masks the typed city in replay text, title and accessible name', () => {
        render(<SentencePill field={field} value={city} shown={city} title="City of birth" />)
        const button = screen.getByRole('button')
        const shown = screen.getByTitle(city)
        expect(shown).toHaveTextContent(city)
        expect(button.getAttribute('aria-label')).toContain(city)
        expect(maskReplayTextIn(city, shown)).not.toContain(city)
        expect(maskReplayAttribute('title', city, shown)).not.toContain(city)
        expect(maskReplayAttribute('aria-label', button.getAttribute('aria-label')!, button)).not.toContain(city)
    })

    it('removes the typed city from click autocapture with its real element ancestry', () => {
        render(<SentencePill field={field} value={city} shown={city} title="City of birth" />)
        const button = screen.getByRole('button')
        const chain: Element[] = []
        for (let element: Element | null = button; element; element = element.parentElement) chain.push(element)
        const event = {
            event: '$autocapture',
            properties: {
                $el_text: city,
                $elements: chain.map((element) => ({
                    tag_name: element.tagName.toLowerCase(),
                    classes: Array.from(element.classList),
                    ...(element === button && {
                        $el_text: city,
                        attr__title: city,
                        'attr__aria-label': button.getAttribute('aria-label'),
                    }),
                })),
            },
        } as unknown as CaptureResult
        expect(JSON.stringify(redactAutocapture(event, 'https://peanut.me/verify'))).not.toContain(city)
    })
})

describe('AnswerPicker: acting as an intermediary', () => {
    const field: PaperworkVerificationField = {
        key: 'actingAsIntermediary',
        kind: 'choice',
        required: true,
        options: ['yes', 'no'],
        value: null,
    }
    const open = (onChange: jest.Mock, value = '') => {
        renderWithIntl(<AnswerPicker field={field} value={value} onChange={onChange} />)
        fireEvent.click(screen.getByTestId('verify-pick-actingAsIntermediary'))
    }

    it('lists "Only for myself" first', () => {
        open(jest.fn())
        const rows = screen.getAllByRole('button', { name: /Only for myself|On behalf of others/ })
        expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual(['Only for myself', 'On behalf of others'])
    })

    it('asks again before "On behalf of others" counts, and "Only for myself" there answers no', () => {
        const onChange = jest.fn()
        open(onChange)
        fireEvent.click(screen.getByRole('button', { name: 'On behalf of others' }))
        expect(onChange).not.toHaveBeenCalled()
        expect(screen.getByTestId('verify-intermediary-confirm')).toHaveTextContent(
            'Sending your own money to family counts as'
        )
        fireEvent.click(screen.getByTestId('verify-intermediary-no'))
        expect(onChange).toHaveBeenCalledWith('no')
    })

    it('answers yes only after the second tap', () => {
        const onChange = jest.fn()
        open(onChange)
        fireEvent.click(screen.getByRole('button', { name: 'On behalf of others' }))
        fireEvent.click(screen.getByTestId('verify-intermediary-yes'))
        expect(onChange).toHaveBeenCalledWith('yes')
    })

    it('does not ask again when the answer is already yes', () => {
        const onChange = jest.fn()
        open(onChange, 'yes')
        fireEvent.click(screen.getByRole('button', { name: 'On behalf of others' }))
        expect(onChange).toHaveBeenCalledWith('yes')
        expect(screen.queryByTestId('verify-intermediary-confirm')).not.toBeInTheDocument()
    })
})
