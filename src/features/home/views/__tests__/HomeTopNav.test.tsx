import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { HomeTopNav } from '../HomeTopNav'

jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/components/Home/InvitesIcon', () => ({ __esModule: true, default: () => null }))

describe('HomeTopNav', () => {
    it('opens the profile through ONE labelled control', () => {
        const { container } = renderWithIntl(<HomeTopNav showRewards={false} />)

        const menu = screen.getByRole('link', { name: 'Open profile' })
        expect(menu).toHaveAttribute('href', '/settings')
        expect(menu).toHaveClass('size-10', 'w-10')
        expect(menu).not.toHaveClass('w-full')
        // one element, one tab stop: a Link wrapping a Button is two, and axe
        // calls that a nested-interactive violation
        expect(container.querySelectorAll('a[href="/settings"]')).toHaveLength(1)
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })

    it('carries no avatar and no chevron (TASK-22142)', () => {
        const { container } = renderWithIntl(<HomeTopNav showRewards={false} />)

        const link = container.querySelector('a[href="/settings"]')!
        // the sticker moved to /profile and the picker; nothing here renders it
        expect(link.querySelector('img')).not.toBeInTheDocument()
        expect(link.querySelector('[role="img"]')).not.toBeInTheDocument()
        // exactly one glyph — the menu icon. A second svg would be the chevron
        // the chip needed to read as tappable, which the button no longer does.
        expect(link.querySelectorAll('svg')).toHaveLength(1)
    })

    it('shows the Points chip only when rewards are on, and it opens Badges & Points (TASK-25403)', () => {
        const { container, rerender } = renderWithIntl(<HomeTopNav showRewards={false} />)
        expect(container.querySelector('a[href="/badges"]')).not.toBeInTheDocument()

        rerender(<HomeTopNav showRewards />)
        expect(screen.getByText('Points').closest('a')).toHaveAttribute('href', '/badges')
        expect(container.querySelector('a[href="/rewards"]')).not.toBeInTheDocument()
    })
})
