import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import AmountInput from '..'

// Blind QA, release 171: in Argentina "15.000" is fifteen thousand pesos.
function setup(symbol: string, decimals = 2) {
    const primary = jest.fn()
    const secondary = jest.fn()
    renderWithIntl(
        <AmountInput
            primaryDenomination={{ symbol, price: 1000, decimals }}
            secondaryDenomination={{ symbol: 'USD', price: 1, decimals: 2 }}
            setPrimaryAmount={primary}
            setSecondaryAmount={secondary}
        />
    )
    const field = screen.getByRole('textbox') as HTMLInputElement
    // each keystroke sends the field's own text plus one character, as a phone does
    const type = (text: string) => {
        for (const character of text) fireEvent.change(field, { target: { value: field.value + character } })
    }
    return { field, primary, secondary, type }
}

describe.each(['ARS', 'R$', 'COP'])('a %s amount reads the local way', (symbol) => {
    it('typed "15.000" is fifteen thousand, shown with its group dot', () => {
        const { field, primary, secondary, type } = setup(symbol)
        type('15.000')
        expect(field.value).toBe('15.000')
        expect(primary).toHaveBeenLastCalledWith('15000')
        expect(secondary).toHaveBeenLastCalledWith('15')
    })

    it('a comma marks the cents', () => {
        const { field, primary, type } = setup(symbol)
        type('1500,5')
        expect(field.value).toBe('1.500,5')
        expect(primary).toHaveBeenLastCalledWith('1500.5')
    })

    it('a pasted local amount keeps its meaning', () => {
        const { field, primary } = setup(symbol)
        fireEvent.change(field, { target: { value: '1.234,56' } })
        expect(field.value).toBe('1.234,56')
        expect(primary).toHaveBeenLastCalledWith('1234.56')
    })

    // Chip review: a pasted "1234.56" must not become 123456
    it('a pasted decimal-point amount keeps its decimals; a pasted group reads as thousands', () => {
        const { field, primary } = setup(symbol)
        fireEvent.change(field, { target: { value: '1234.56' } })
        expect(field.value).toBe('1.234,56')
        expect(primary).toHaveBeenLastCalledWith('1234.56')
        fireEvent.change(field, { target: { value: '15.000' } })
        expect(primary).toHaveBeenLastCalledWith('15000')
        fireEvent.change(field, { target: { value: '1,234.56' } })
        expect(primary).toHaveBeenLastCalledWith('1234.56')
    })

    // review of ui#4441: a bulk edit is not a paste of a decimal point; the field's own dots stay group dots
    it('deleting several digits or pasting digits keeps the field dots as group dots', () => {
        const { field, primary } = setup(symbol)
        fireEvent.change(field, { target: { value: '12345' } })
        expect(field.value).toBe('12.345')
        fireEvent.change(field, { target: { value: '12.3' } })
        expect(primary).toHaveBeenLastCalledWith('123')
        fireEvent.change(field, { target: { value: '1000' } })
        fireEvent.change(field, { target: { value: '1.000500' } })
        expect(primary).toHaveBeenLastCalledWith('1000500')
    })

    it('deleting a digit regroups the rest', () => {
        const { field, primary, type } = setup(symbol)
        type('15000')
        expect(field.value).toBe('15.000')
        fireEvent.change(field, { target: { value: '15.00' } })
        expect(field.value).toBe('1.500')
        expect(primary).toHaveBeenLastCalledWith('1500')
    })

    it('shows the local conversion line after a toggle to USD', () => {
        const { type } = setup(symbol)
        type('15000,5')
        fireEvent.click(screen.getByRole('button', { name: /switch currency/i }))
        expect(screen.getByText(`≈ ${symbol} 15.000,50`)).toBeInTheDocument()
    })
})

// Chip on ui#4453 (BLOCKING): on a keypad with no comma key, "10.50" typed key by key lost its dot and became 1,050
describe.each(['ARS', 'R$', 'COP'])('a %s amount typed with a dot keypad', (symbol) => {
    it.each([
        ['10.', '10.', '10.'],
        ['10.5', '10.5', '10.5'],
        ['10.50', '10.50', '10.50'],
        ['1.000', '1.000', '1000'],
        ['1.000,50', '1.000,50', '1000.50'],
        ['15.000', '15.000', '15000'],
    ])('typed %j shows %j and sends %j', (keys, shown, sent) => {
        const { field, primary, type } = setup(symbol)
        type(keys)
        expect(field.value).toBe(shown)
        expect(primary).toHaveBeenLastCalledWith(sent)
    })

    it.each([
        ['10.', '10,', '10.'],
        ['10.5', '10,5', '10.5'],
        ['10.50', '10,50', '10.50'],
        ['1.000', '1.000', '1000'],
        ['1.000,50', '1.000,50', '1000.50'],
        ['15.000', '15.000', '15000'],
    ])('pasted %j shows %j and sends %j', (text, shown, sent) => {
        const { field, primary } = setup(symbol)
        fireEvent.change(field, { target: { value: text } })
        expect(field.value).toBe(shown)
        expect(primary).toHaveBeenLastCalledWith(sent)
    })

    it('a second typed dot changes nothing, and deleting back keeps the decimal', () => {
        const { field, primary, type } = setup(symbol)
        type('10.5.')
        expect(field.value).toBe('10.5')
        expect(primary).toHaveBeenLastCalledWith('10.5')
        fireEvent.change(field, { target: { value: '10.' } })
        expect(primary).toHaveBeenLastCalledWith('10.')
        type('7')
        expect(primary).toHaveBeenLastCalledWith('10.7')
    })

    it('a comma after the typed dot takes its place, and the next digits never extend the amount', () => {
        const { field, primary, type } = setup(symbol)
        type('50.50,')
        expect(field.value).toBe('50,50')
        type('25')
        expect(field.value).toBe('50,50')
        expect(primary).toHaveBeenLastCalledWith('50.50')
    })
})

it('a decimal-point currency keeps the decimal point', () => {
    const { field, primary, type } = setup('MXN')
    type('15.5')
    expect(field.value).toBe('15.5')
    expect(primary).toHaveBeenLastCalledWith('15.5')
})

// Chip on ui#4754 (BLOCKING): the comma left the field at once, so "50000,50" typed key by key sent 5000050
describe('a currency with no decimals', () => {
    it.each([
        ['COP', '50000,50', '50.000,', '50000', '50.000'],
        ['COP', '50000.50', '50.000.50', '50000', '50.000'],
        ['COP', '50000.50,', '50.000,', '50000', '50.000'],
        ['COP', '50000.50,00', '50.000,', '50000', '50.000'],
        ['COP', '50.000', '50.000', '50000', '50.000'],
        ['COP', '1.500.000,99', '1.500.000,', '1500000', '1.500.000'],
        ['COP', ',5', ',', '', ''],
        ['CLP', '5000.50', '5000.', '5000', '5000'],
        ['CLP', '5000,50', '5000.', '5000', '5000'],
    ])('%s typed %j shows %j and sends %j; on leaving the field it reads %j', (symbol, keys, shown, sent, left) => {
        const { field, primary, type } = setup(symbol, 0)
        type(keys)
        expect(field.value).toBe(shown)
        expect(primary).toHaveBeenLastCalledWith(sent)
        fireEvent.blur(field)
        expect(field.value).toBe(left)
        expect(primary).toHaveBeenLastCalledWith(sent)
    })

    it.each([
        ['1.234.567', '1234567'],
        ['50.000,50', '50000'],
        ['1,234.56', '1234'],
    ])('pasted %j sends %j', (text, sent) => {
        const { field, primary } = setup('COP', 0)
        fireEvent.change(field, { target: { value: text } })
        expect(primary).toHaveBeenLastCalledWith(sent)
    })

    it('deleting the separator lets the next digit extend the amount again', () => {
        const { field, primary, type } = setup('COP', 0)
        type('50000,5')
        fireEvent.change(field, { target: { value: '50.000' } })
        type('0')
        expect(field.value).toBe('500.000')
        expect(primary).toHaveBeenLastCalledWith('500000')
    })

    it('a digit deleted after leaving the field regroups the rest', () => {
        const { field, primary, type } = setup('COP', 0)
        type('5000.5')
        fireEvent.blur(field)
        fireEvent.change(field, { target: { value: '5.00' } })
        expect(field.value).toBe('500')
        expect(primary).toHaveBeenLastCalledWith('500')
    })
})

it.each([
    ['$', 2, '0.00'],
    ['ARS', 2, '0,00'],
    ['COP', 0, '0'],
])('an empty %s field with %s decimals shows "%s"', (symbol, decimals, placeholder) => {
    renderWithIntl(<AmountInput primaryDenomination={{ symbol, price: 1, decimals }} setPrimaryAmount={jest.fn()} />)
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', placeholder)
})
