/**
 * TASK-21903: mobile browsers open the keyboard only when focus() runs inside a
 * tap. The choose and confirm steps share one input, so autoFocus never ran
 * again and the user had to tap the dots on the confirm step.
 */
import React from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { IntlWrapper } from '@/test-utils/intl'
import CardPinSetupFlow from '@/components/Card/CardPinSetupFlow'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/services/rain', () => ({
    rainApi: { setCardPin: jest.fn() },
    RainCardRateLimitError: class RainCardRateLimitError extends Error {},
}))

const pinInput = () => screen.getByLabelText('PIN input')
const type = (digits: string) => fireEvent.change(pinInput(), { target: { value: digits } })
// a tap moves focus to the button before its click handler runs
const tap = (name: string) => {
    const button = screen.getByRole('button', { name })
    button.focus()
    fireEvent.click(button)
}

const renderConfirmStep = () => {
    render(
        <IntlWrapper>
            <CardPinSetupFlow cardId="card-1" onDone={jest.fn()} />
        </IntlWrapper>
    )
    type('2580')
    tap('Continue')
}

describe('CardPinSetupFlow keyboard focus', () => {
    it('focuses the input inside the Continue tap, before the confirm step renders', () => {
        render(
            <IntlWrapper>
                <CardPinSetupFlow cardId="card-1" onDone={jest.fn()} />
            </IntlWrapper>
        )
        type('2580')
        const headings: (string | null)[] = []
        pinInput().addEventListener('focus', () => headings.push(screen.getByRole('heading').textContent))
        const titleOnChooseStep = screen.getByRole('heading').textContent
        pinInput().blur()

        tap('Continue')

        expect(headings).toEqual([titleOnChooseStep])
        expect(screen.getByRole('heading').textContent).not.toBe(titleOnChooseStep)
        expect(pinInput()).toHaveFocus()
        expect(pinInput()).toHaveValue('')
    })

    it('focuses the input again after a mismatch', () => {
        renderConfirmStep()
        type('1397')

        tap('Save')

        expect(screen.getByText('PINs do not match')).toBeInTheDocument()
        expect(pinInput()).toHaveFocus()
    })
})
