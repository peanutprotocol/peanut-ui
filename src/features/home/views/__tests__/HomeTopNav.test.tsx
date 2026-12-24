import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import { HomeTopNav } from '../HomeTopNav'

jest.mock('@/hooks/useAppHaptic', () => ({ useAppHaptic: () => ({ triggerHaptic: jest.fn() }) }))
jest.mock('@/components/Home/InvitesIcon', () => ({ __esModule: true, default: () => <span data-testid="star" /> }))
let mockNavidad = false
jest.mock('@/features/seasonal/useChristmasThemeActive', () => ({ useChristmasThemeActive: () => mockNavidad }))

beforeEach(() => {
    mockNavidad = false
})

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

    it('shows the Rewards chip only when rewards are on, and it opens Rewards (TASK-25833)', () => {
        const { container, rerender } = renderWithIntl(<HomeTopNav showRewards={false} />)
        expect(container.querySelector('a[href="/rewards"]')).not.toBeInTheDocument()

        rerender(<HomeTopNav showRewards />)
        expect(screen.getByText('Rewards').closest('a')).toHaveAttribute('href', '/rewards')
        expect(container.querySelector('a[href="/badges"]')).not.toBeInTheDocument()
    })

    it('wears the santa hat on the Rewards chip only during the Navidad window', () => {
        const { rerender } = renderWithIntl(<HomeTopNav showRewards />)
        expect(screen.getByTestId('star')).toBeInTheDocument()
        expect(screen.queryByTestId('home-rewards-hat')).not.toBeInTheDocument()

        mockNavidad = true
        rerender(<HomeTopNav showRewards />)
        const hat = screen.getByTestId('home-rewards-hat')
        // decorative: the chip's name stays "Rewards"
        expect(hat).toHaveAttribute('alt', '')
        expect(hat.closest('a')).toHaveAttribute('href', '/rewards')
        expect(screen.queryByTestId('star')).not.toBeInTheDocument()
        expect(screen.getByRole('link', { name: 'Rewards' })).toBeInTheDocument()
    })

    it('shows no hat when the Rewards chip is off, even during the Navidad window', () => {
        mockNavidad = true
        renderWithIntl(<HomeTopNav showRewards={false} />)
        expect(screen.queryByTestId('home-rewards-hat')).not.toBeInTheDocument()
    })
})

it('keeps Wrapped opt-in and links only into the authenticated Home route', () => {
    const { rerender } = renderWithIntl(<HomeTopNav showRewards />)
    expect(screen.queryByRole('link', { name: 'Wrapped ’26' })).not.toBeInTheDocument()
    rerender(<HomeTopNav showRewards showWrapped />)
    expect(screen.getByRole('link', { name: 'Wrapped ’26' })).toHaveAttribute('href', '/home/wrapped')
    expect(screen.getByRole('link', { name: 'Rewards' })).toBeInTheDocument()
})
