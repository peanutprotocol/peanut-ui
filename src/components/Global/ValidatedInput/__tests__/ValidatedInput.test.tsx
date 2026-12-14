/** @jest-environment jsdom */
import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import ValidatedInput from '..'

it('tells the caller when the clear button empties the field', () => {
    const onClear = jest.fn()
    const onUpdate = jest.fn()
    renderWithIntl(
        <ValidatedInput
            aria-label="Username"
            value="abcd"
            validate={() => new Promise(() => undefined)}
            shouldValidate={() => false}
            onUpdate={onUpdate}
            onClear={onClear}
        />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onClear).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenLastCalledWith({ value: '', isValid: false, isChanging: false })
})

it('renders a wrapping monospace textarea in multiline mode and strips newlines', () => {
    const onUpdate = jest.fn()
    const addr = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F'
    renderWithIntl(
        <ValidatedInput
            aria-label="Wallet address"
            value={addr}
            validate={() => new Promise(() => undefined)}
            shouldValidate={() => false}
            onUpdate={onUpdate}
            multiline
            monospace
        />
    )
    const field = screen.getByLabelText('Wallet address')
    expect(field.tagName).toBe('TEXTAREA')
    expect(field).toHaveClass('break-all', 'font-mono', 'select-text')

    const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    field.dispatchEvent(enterEvent)
    expect(enterEvent.defaultPrevented).toBe(true)

    fireEvent.change(field, { target: { value: `${addr}\n` } })
    expect(onUpdate).toHaveBeenLastCalledWith({ value: addr, isValid: false, isChanging: true })
})
