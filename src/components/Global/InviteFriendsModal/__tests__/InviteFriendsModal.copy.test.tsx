import type { ReactNode } from 'react'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import InviteFriendsModal from '..'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
let mockUser: { residence: { declared: { country: string } } } | null = null
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: mockUser }) }))
jest.mock('@/hooks/useReferralOfferForMe', () => ({ useReferralOfferForMe: () => true }))
jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: ({ description, content }: { description: string; content: ReactNode }) => (
        <div>
            <p data-testid="invite-modal-description">{description}</p>
            {content}
        </div>
    ),
}))
jest.mock('@/components/Global/ShareButton', () => ({ __esModule: true, default: () => null }))

const copy = en.global.inviteFriendsModal

describe('InviteFriendsModal description without the offer', () => {
    it('uses neutral copy with no reward promise per friend payment', () => {
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" />)

        expect(screen.getByTestId('invite-modal-description')).toHaveTextContent(copy.descriptionNoRewards)
    })
})

describe('Rewards season share guard', () => {
    beforeEach(() => {
        mockUser = { residence: { declared: { country: 'AR' } } }
        jest.useFakeTimers({ now: new Date('2026-12-15T12:00:00Z') })
    })
    afterEach(() => {
        mockUser = null
        jest.useRealTimers()
    })

    it('sends a neutral invitation if the API has stopped the campaign', () => {
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" inviteOffer={null} />)
        expect(screen.getByTestId('invite-modal-description')).toHaveTextContent(copy.descriptionNoRewards)
    })

    it('uses the inviter reward from the same API step as the offer screen', () => {
        renderWithIntl(
            <InviteFriendsModal
                visible
                onClose={jest.fn()}
                username="satoshi"
                inviteOffer={{ spend: 100, reward: 10, inviterReward: 15 }}
            />
        )
        expect(screen.getByTestId('invite-modal-description')).toHaveTextContent('When they spend $100, you get $15.')
    })
})
