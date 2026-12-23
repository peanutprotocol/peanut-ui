import React from 'react'
import { render, screen } from '@testing-library/react'
import { SeatedSantaEdge } from '../SeatedSantaEdge'

jest.mock('next/image', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => React.createElement('img', props as Record<string, string>),
}))

const SHORT_SCREEN = '[@media_screen_and_(max-height:740px)]'

describe('SeatedSantaEdge', () => {
    it('renders the seated santa image with print:hidden and non-interactive styling when enabled', () => {
        const { container } = render(
            <SeatedSantaEdge enabled>
                <div data-testid="hero-card">card</div>
            </SeatedSantaEdge>
        )

        const santa = screen.getByTestId('seated-santa-edge')
        expect(santa).toHaveAttribute('aria-hidden', 'true')
        expect(santa).toHaveAttribute('alt', '')
        expect(santa).toHaveClass('pointer-events-none', 'select-none', 'print:hidden', '-top-25', 'w-24')
        expect(container.firstChild).toHaveClass('mt-16', 'pt-12', 'print:mt-0', 'print:pt-0')
        // short screens: smaller santa, less headroom, so the page under it fits above the bottom nav.
        // the query is screen only, or it would beat the print resets
        expect(santa).toHaveClass(`${SHORT_SCREEN}:-top-16`, `${SHORT_SCREEN}:w-16`)
        expect(container.firstChild).toHaveClass(`${SHORT_SCREEN}:mt-10`, `${SHORT_SCREEN}:pt-6`)
        expect(screen.getByTestId('hero-card')).toBeInTheDocument()
    })

    it('renders children directly with no extra wrapper or margin when disabled', () => {
        const { container } = render(
            <SeatedSantaEdge enabled={false}>
                <div data-testid="hero-card">card</div>
            </SeatedSantaEdge>
        )

        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        expect(container.firstChild).toBe(screen.getByTestId('hero-card'))
    })

    it('follows the christmas theme window by default', () => {
        const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-25T12:00:00Z'))
        try {
            const { rerender } = render(
                <SeatedSantaEdge>
                    <div data-testid="hero-card">card</div>
                </SeatedSantaEdge>
            )
            expect(screen.getByTestId('seated-santa-edge')).toBeInTheDocument()

            nowSpy.mockReturnValue(Date.parse('2027-02-01T12:00:00Z'))
            rerender(
                <SeatedSantaEdge>
                    <div data-testid="hero-card">card</div>
                </SeatedSantaEdge>
            )
            expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        } finally {
            nowSpy.mockRestore()
        }
    })
})
