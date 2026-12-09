import type { ReactNode } from 'react'
import { screen } from '@testing-library/react'
import { renderWithIntl } from '@/test-utils/intl'
import en from '@/i18n/app/messages/en.json'
import InviteFriendsModal from '..'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
// no residence, so the sharer sees no offer
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null }) }))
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
// true only once the api has put the user on the old rewards
let mockOldPromise = true
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({ useOldRewardsPromise: () => mockOldPromise }))

const copy = en.global.inviteFriendsModal

describe('InviteFriendsModal description without the offer', () => {
    it('says what the v3 rewards screen says, and the same until the api answers: no reward per friend payment', () => {
        mockOldPromise = false
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" />)

        expect(screen.getByTestId('invite-modal-description')).toHaveTextContent(copy.descriptionNoRewards)
    })

    it('keeps the legacy line while the legacy rewards screen is live', () => {
        mockOldPromise = true
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" />)

        expect(screen.getByTestId('invite-modal-description')).toHaveTextContent(copy.description)
    })
})
