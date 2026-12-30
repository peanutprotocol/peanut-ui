/**
 * people invited and your circle load as their loaded screens (UX audit l4-f6): the cards and rows sit where the
 * data lands, so nothing jumps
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

import { RewardsCircleSkeleton } from '../RewardsCircleSkeleton'
import { RewardsFriendsSkeleton } from '../RewardsFriendsSkeleton'

const renderFriends = (showMoney: boolean) =>
    renderWithIntl(<RewardsFriendsSkeleton title="People invited" showMoney={showMoney} onPrev={jest.fn()} />)

describe('RewardsFriendsSkeleton', () => {
    it('draws the info circle, the earned card, the circle, the friends list and a grey invite button', () => {
        renderFriends(true)
        expect(document.querySelector('.p-6')).toBeInTheDocument()
        expect(document.querySelector('.h-64')).toBeInTheDocument()
        expect(screen.getByRole('status')).toHaveTextContent('Loading')
        // each friend row keeps the 40px of the avatar and its progress ring
        expect(screen.getByRole('status').querySelectorAll('.size-10')).toHaveLength(3)
        expect(screen.getByTestId('nav-right').querySelector('[data-testid="skeleton"]')).toHaveClass('size-10')
        // no live button while loading: with no friends the loaded one sits at the top, so it would jump
        expect(screen.queryByRole('link')).toBeNull()
        expect(document.querySelector('.h-11.rounded-full')).toBeInTheDocument()
    })

    it('leaves out the earned card when money does not show', () => {
        renderFriends(false)
        expect(document.querySelector('.p-6')).not.toBeInTheDocument()
        expect(document.querySelector('.h-64')).toBeInTheDocument()
    })
})

describe('RewardsCircleSkeleton', () => {
    it('draws the circle card, then one friends row', () => {
        renderWithIntl(<RewardsCircleSkeleton title="Your circle" onPrev={jest.fn()} />)
        expect(screen.getByText('Your circle')).toBeInTheDocument()
        expect(screen.getByTestId('nav-right').querySelector('[data-testid="skeleton"]')).toHaveClass('size-10')
        expect(document.querySelector('.aspect-square')).toBeInTheDocument()
        // title and count, no avatar: the loaded row shows text only
        expect(screen.getByRole('status').querySelectorAll('[data-testid="skeleton"]').length).toBe(2)
    })
})
