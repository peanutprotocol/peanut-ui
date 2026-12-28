/**
 * the rewards skeleton leaves the room a returning user's loaded screen takes (UX audit l4-f2), so the balance card
 * and the rows under it do not move when the data lands
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'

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
    it('draws the balance card with no santa and no How it works link, then the Earned so far and season rows', () => {
        renderWithIntl(<RewardsSkeleton title="Rewards" onPrev={jest.fn()} />)
        // amount, label and button in the card; How it works lives in the header on the loaded screen
        expect(cardOf()?.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(3)
        expect(cardOf()).not.toHaveClass('pt-16')
        expect(screen.queryByTestId('seated-santa-edge')).not.toBeInTheDocument()
        // two separate rows, each its own list; the running season row has one line, as loaded
        const [earned, season] = screen.getAllByRole('status')
        expect(earned.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(3)
        expect(season.querySelectorAll('[data-testid="skeleton"]')).toHaveLength(2)
    })
})
