import { render, screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { Skeleton } from '../Skeleton'
import { SkeletonList } from '../SkeletonList'

describe('Skeleton', () => {
    it('takes the slot size from the caller and stays hidden from screen readers', () => {
        render(<Skeleton className="h-4 w-32" />)
        const block = screen.getByTestId('skeleton')
        expect(block).toHaveClass('h-4', 'w-32', 'bg-background-skeleton')
        expect(block).toHaveAttribute('aria-hidden', 'true')
    })

    // jsdom has no media queries, so the reduced-motion rule is checked as the class that carries it
    it('stops the pulse for users who ask for reduced motion', () => {
        render(<Skeleton className="rounded-full" />)
        expect(screen.getByTestId('skeleton')).toHaveClass('animate-pulse', 'motion-reduce:animate-none')
    })
})

describe('SkeletonList', () => {
    it('draws the asked number of rows and announces one loading status', () => {
        renderWithIntl(<SkeletonList count={3} body trailing />)
        const status = screen.getByRole('status')
        expect(status).toHaveTextContent('Loading')
        // each row: leading, title, body and trailing placeholders
        expect(screen.getAllByTestId('skeleton')).toHaveLength(3 * 4)
    })

    it('leaves out the slots a row does not have', () => {
        renderWithIntl(<SkeletonList count={2} />)
        expect(screen.getAllByTestId('skeleton')).toHaveLength(2 * 2)
    })
})
