/**
 * the rewards skeleton leaves the room a returning user's loaded screen takes (UX audit l4-f2), so the balance card
 * and the rows under it do not move when the data lands
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'

let mockChristmas = false
jest.mock('@/features/seasonal/useChristmasThemeActive', () => ({ useChristmasThemeActive: () => mockChristmas }))
jest.mock('@/components/Global/NavHeader', () => {
    function MockNavHeader({ title }: { title: string }) {
        return <h1>{title}</h1>
    }
    return MockNavHeader
})

import { RewardsSkeleton } from '../RewardsSkeleton'

// the balance card is the one p-6 surface on the skeleton, as on the loaded screen
const cardOf = () => document.querySelector('.p-6')

describe('RewardsSkeleton', () => {
    it('draws the balance card with the How it works link, then the Earned so far and season rows', () => {
        renderWithIntl(<RewardsSkeleton title="Rewards" onPrev={jest.fn()} />)
        // amount, label, button and link in the card
        expect(cardOf()?.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(4)
        // two separate rows, each its own list
        expect(screen.getAllByRole('status')).toHaveLength(2)
    })

    it('seats santa on the card and pads for its feet while the christmas theme runs', () => {
        mockChristmas = true
        renderWithIntl(<RewardsSkeleton title="Rewards" onPrev={jest.fn()} />)
        expect(screen.getByTestId('seated-santa-edge')).toBeInTheDocument()
        expect(cardOf()).toHaveClass('pt-16', '[@media_screen_and_(max-height:740px)]:pt-10')
    })

    it('leaves no santa room outside the christmas theme', () => {
        mockChristmas = false
        renderWithIntl(<RewardsSkeleton title="Rewards" onPrev={jest.fn()} />)
        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        expect(cardOf()).not.toHaveClass('pt-16')
    })
})
