/**
 * the rewards skeleton leaves the room a returning user's loaded screen takes (UX audit l4-f2), so the balance card
 * and the rows under it do not move when the data lands
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'

jest.mock('@/components/Global/NavHeader', () => {
    function MockNavHeader({ title, rightElement }: { title: string; rightElement?: React.ReactNode }) {
        return (
            <header>
                <h1>{title}</h1>
                <div data-testid="nav-right">{rightElement}</div>
            </header>
        )
    }
    return MockNavHeader
})

import { RewardsSkeleton } from '../RewardsSkeleton'

// the balance card is the one p-6 surface on the skeleton, as on the loaded screen
const cardOf = () => document.querySelector('.p-6')

describe('RewardsSkeleton', () => {
    it('draws a grey info circle, the balance card with no santa, then the Earned so far and season rows', () => {
        renderWithIntl(<RewardsSkeleton title="Rewards" onPrev={jest.fn()} />)
        // How it works lives in the header on the loaded screen: a grey nav circle holds its place, no link
        expect(screen.getByTestId('nav-right').querySelector('[data-testid="skeleton"]')).toHaveClass('size-10')
        expect(screen.queryByRole('button')).toBeNull()
        // amount, label, expiry line and button in the card
        expect(cardOf()?.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(4)
        expect(cardOf()).not.toHaveClass('pt-16')
        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        // two separate rows, each its own list; the running season row has one line, as loaded
        const [earned, season] = screen.getAllByRole('status')
        expect(earned.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(3)
        expect(season.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(2)
    })
})
