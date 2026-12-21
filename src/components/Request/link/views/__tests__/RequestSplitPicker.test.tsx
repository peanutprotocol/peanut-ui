/**
 * RequestSplitPicker — the people count on a request opened from "Split this
 * bill" (TASK-25900). The hook owns the math; this is what the row says.
 */
import { IntlWrapper } from '@/test-utils/intl'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { RequestSplitPicker } from '../RequestSplitPicker'

const renderPicker = (props: Partial<React.ComponentProps<typeof RequestSplitPicker>> = {}) => {
    const onChange = jest.fn()
    render(
        <RequestSplitPicker
            people={2}
            options={[2, 3, 4, 5, 6, 7, 8, 9, 10]}
            billCents={3000}
            shareCents={1500}
            onChange={onChange}
            {...props}
        />,
        { wrapper: IntlWrapper }
    )
    return onChange
}

describe('RequestSplitPicker', () => {
    it('names the count and each share of the bill', () => {
        renderPicker()

        expect(screen.getByText('Split between')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Split between: 2 people' })).toHaveTextContent('2 people')
        expect(screen.getByText('Bill $30, $15 each')).toBeInTheDocument()
    })

    it('writes a share with cents in two decimals', () => {
        renderPicker({ people: 3, billCents: 1000, shareCents: 333 })
        expect(screen.getByText('Bill $10, $3.33 each')).toBeInTheDocument()
    })

    it('lists every count and reports the one picked', async () => {
        const onChange = renderPicker()

        fireEvent.click(screen.getByRole('button', { name: 'Split between: 2 people' }))
        expect(screen.getByRole('button', { name: '10 people' })).toBeInTheDocument()
        // the drawer closes after the choice resolves
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: '3 people' }))
        })

        expect(onChange).toHaveBeenCalledWith(3)
    })

    // a typed amount is the requester's own: the row names no count
    it('asks for a count, with no share line, once an amount was typed', () => {
        renderPicker({ people: null, shareCents: null })

        expect(screen.getByRole('button', { name: 'Split between: Choose' })).toBeInTheDocument()
        expect(screen.queryByText(/each/)).not.toBeInTheDocument()
    })

    it('cannot change once the request exists', () => {
        renderPicker({ disabled: true })
        expect(screen.getByRole('button', { name: 'Split between: 2 people' })).toBeDisabled()
    })
})
