/**
 * people invited and your circle load as their loaded screens (UX audit l4-f6): the cards and rows sit where the
 * data lands, so nothing jumps
 */
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'

jest.mock('@/components/Global/NavHeader', () => {
    function MockNavHeader({ title }: { title: string }) {
        return <h1>{title}</h1>
    }
    return MockNavHeader
})

import { RewardsCircleSkeleton } from '../RewardsCircleSkeleton'
import { RewardsFriendsSkeleton } from '../RewardsFriendsSkeleton'

const renderFriends = (showMoney: boolean) =>
    renderWithIntl(
        <RewardsFriendsSkeleton
            title="People invited"
            inviteLabel="Invite friends"
            showMoney={showMoney}
            onPrev={jest.fn()}
        />
    )

describe('RewardsFriendsSkeleton', () => {
    it('draws the earned card, the circle and the friends list, with a working invite button', () => {
        renderFriends(true)
        expect(document.querySelector('.p-6')).toBeInTheDocument()
        expect(document.querySelector('.h-64')).toBeInTheDocument()
        expect(screen.getByRole('status')).toHaveTextContent('Loading')
        // each friend row keeps the 40px of the avatar and its progress ring
        expect(screen.getByRole('status').querySelectorAll('.size-10')).toHaveLength(3)
        expect(screen.getByRole('link', { name: 'Invite friends' })).toHaveAttribute('href', '/rewards?invite=true')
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
        expect(document.querySelector('.aspect-square')).toBeInTheDocument()
        // title and count, no avatar: the loaded row shows text only
        expect(screen.getByRole('status').querySelectorAll('[data-testid="skeleton"]').length).toBe(2)
    })
})
