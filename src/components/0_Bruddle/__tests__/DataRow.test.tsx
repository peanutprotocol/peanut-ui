import { fireEvent, screen } from '@testing-library/react'
import { renderWithIntl as render } from '@/test-utils/intl'
import { DataRow } from '../DataRow'

jest.mock('@/components/Global/CopyToClipboard', () => ({
    __esModule: true,
    default: ({ textToCopy }: { textToCopy: string }) => (
        <button data-testid="copy-value" data-copy-value={textToCopy} />
    ),
}))

describe('DataRow', () => {
    test('renders label and value', () => {
        render(<DataRow label="Fee" value="$0.10" />)
        expect(screen.getByText('Fee')).toBeInTheDocument()
        expect(screen.getByText('$0.10')).toBeInTheDocument()
    })

    test('clickable row activates on click and keyboard', () => {
        const onClick = jest.fn()
        render(<DataRow label="Details" value="show" onClick={onClick} />)
        const row = screen.getByRole('button')
        fireEvent.click(row)
        fireEvent.keyDown(row, { key: 'Enter' })
        fireEvent.keyDown(row, { key: ' ' })
        expect(onClick).toHaveBeenCalledTimes(3)
    })

    test('non-clickable row exposes no button role', () => {
        render(<DataRow label="Fee" value="$0.10" />)
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })

    test('loading replaces the value', () => {
        render(<DataRow label="Fee" value="$0.10" loading />)
        expect(screen.queryByText('$0.10')).not.toBeInTheDocument()
    })

    test('trailing slot renders next to the value', () => {
        render(<DataRow label="Limit" value="$500" trailing={<button>Edit</button>} />)
        expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    })

    test('a stacked row puts the value under the label, full width and left-aligned', () => {
        const { container } = render(<DataRow label="Decline reason" value="A long sentence" stacked />)
        expect(container.querySelector('.ds-data-row')).toHaveClass('flex-col', 'items-start')
        const value = container.querySelector('.ds-data-row-value')
        expect(value).toHaveClass('w-full', 'justify-start', 'text-left')
        expect(value).not.toHaveClass('justify-end', 'text-right')
    })

    test('a default row keeps the value right-aligned beside the label', () => {
        const { container } = render(<DataRow label="Fee" value="$0.10" />)
        expect(container.querySelector('.ds-data-row')).not.toHaveClass('flex-col')
        expect(container.querySelector('.ds-data-row-value')).toHaveClass('justify-end', 'text-right')
    })

    test('keeps the full copy value when an identifier has an abbreviated display', () => {
        render(
            <DataRow label="Reference" value="FIXTURE…D" allowCopy copyValue="FIXTURE-RECEIPT-IDENTIFIER-FULL-VALUE" />
        )

        expect(screen.getByText('FIXTURE…D')).toBeInTheDocument()
        expect(screen.getByTestId('copy-value')).toHaveAttribute(
            'data-copy-value',
            'FIXTURE-RECEIPT-IDENTIFIER-FULL-VALUE'
        )
    })

    test('moreInfoText renders a keyboard-focusable More info button with a 44px hit-area extension', () => {
        render(<DataRow label="From" value="abstaging" moreInfoText="Sent via Pix by Avenia." />)
        const button = screen.getByRole('button', { name: 'More info' })
        expect(button).toHaveClass('relative', 'after:absolute', 'after:-inset-3.5')
        expect(button).toHaveAttribute('aria-describedby')
    })

    test('copyOnRowTap makes the whole row the copy button', () => {
        const { container } = render(<DataRow label="Alias" value="peanut.alias" allowCopy copyOnRowTap />)
        const row = container.querySelector('.ds-data-row')
        expect(row).toHaveAttribute('role', 'button')
        expect(row).toHaveAttribute('tabindex', '0')
    })

    test('without copyOnRowTap only the icon copies', () => {
        const { container } = render(<DataRow label="Alias" value="peanut.alias" allowCopy />)
        const row = container.querySelector('.ds-data-row')
        expect(row).not.toHaveAttribute('role')
    })
})
