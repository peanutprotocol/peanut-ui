import React from 'react'
import { render, screen } from '@testing-library/react'
import { SuccessViewDetailsCard } from '../SuccessViewDetailsCard'

jest.mock('next-intl', () => ({
    useTranslations: () => (key: string, values?: Record<string, string>) =>
        values ? `${key}:${JSON.stringify(values)}` : key,
}))

describe('SuccessViewDetailsCard', () => {
    it('animates only the icon after the link has been funded', () => {
        const view = render(<SuccessViewDetailsCard title="Creating link" amountDisplay="25.00" status="pending" />)
        expect(view.container.querySelector('.app-success')).toBeNull()
        view.rerender(<SuccessViewDetailsCard title="Link created" amountDisplay="25.00" status="completed" />)
        expect(view.container.querySelectorAll('.app-success')).toHaveLength(1)
        expect(screen.getByText('$25.00').closest('.app-success')).toBeNull()
    })

    it('renders the amount as one unbreakable "$25.00"', () => {
        render(<SuccessViewDetailsCard title="Link created!" amountDisplay="25.00" />)

        // "$ 25.00" had a breaking space and wrapped onto two lines on a 320px phone
        const amount = screen.getByRole('heading', { level: 2 })
        expect(amount.textContent).toBe('$25.00')
        expect(amount).toHaveClass('text-heading-m', 'xs:text-heading-l', 'whitespace-nowrap', 'tabular-nums')
    })

    it('keeps the badge on the title row only, so the amount gets the full column width', () => {
        render(<SuccessViewDetailsCard title="Link created!" amountDisplay="25.00" />)

        const title = screen.getByRole('heading', { level: 1 })
        const badge = screen.getByText('status.completed')
        const amount = screen.getByRole('heading', { level: 2 })
        const titleRow = title.parentElement as HTMLElement

        expect(titleRow).toContainElement(badge)
        expect(badge).toHaveClass('shrink-0')
        expect(titleRow).not.toContainElement(amount)
        // the text column may shrink below its content, so a long title wraps instead of overflowing
        expect(titleRow.parentElement).toHaveClass('min-w-0', 'flex-1')
        expect(titleRow.parentElement).toContainElement(amount)
    })

    it('omits the amount and the description when they are not passed', () => {
        render(<SuccessViewDetailsCard title="Link created!" />)

        expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
        expect(screen.queryByText(/successViewDetailsCard\.for/)).not.toBeInTheDocument()
    })

    it("keeps a caller's top padding next to its own padding", () => {
        const { container, rerender } = render(<SuccessViewDetailsCard title="Link created!" />)
        const card = () => container.firstChild as HTMLElement

        expect(card()).toHaveClass('p-6')

        rerender(
            <SuccessViewDetailsCard
                title="Link created!"
                className="pt-16 [@media_screen_and_(max-height:740px)]:pt-10"
            />
        )
        expect(card()).toHaveClass('p-6', 'pt-16', '[@media_screen_and_(max-height:740px)]:pt-10')
    })
})
