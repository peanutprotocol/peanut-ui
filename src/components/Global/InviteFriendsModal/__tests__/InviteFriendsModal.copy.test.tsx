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

const copy = en.global.inviteFriendsModal

describe('InviteFriendsModal description without the offer', () => {
    it('uses neutral copy with no reward promise per friend payment', () => {
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" />)

        expect(screen.getByTestId('invite-modal-description')).toHaveTextContent(copy.descriptionNoRewards)
    })
})
