import type { ReactNode } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import posthog from 'posthog-js'
import { renderWithIntl } from '@/test-utils/intl'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import InviteFriendsModal from '..'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))
// the api has put this user on the old rewards
jest.mock('@/features/rewards/v3/useRewardsV3Screen', () => ({ useOldRewardsPromise: () => true }))
jest.mock('@/hooks/useAppOrigin', () => ({ useAppOrigin: () => 'https://peanut.me' }))
jest.mock('@/context/authContext', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('@/components/Global/ActionModal', () => ({
    __esModule: true,
    default: ({ content }: { content: ReactNode }) => <div>{content}</div>,
}))
// the channel the real share hook reports; its own suite proves how it picks one
let mockChannel = 'native_share'
jest.mock('@/components/Global/ShareButton', () => ({
    __esModule: true,
    default: ({ onSuccess }: { onSuccess?: (channel: string) => void }) => (
        <button onClick={() => onSuccess?.(mockChannel)}>share</button>
    ),
}))

const capture = posthog.capture as jest.Mock

beforeEach(() => capture.mockClear())

describe('InviteFriendsModal share events', () => {
    it('marks the impression as a shown QR', () => {
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" source="points_page" />)

        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            source: 'points_page',
            link_type: 'invite_code',
            channel: 'qr_shown',
        })
    })

    it.each(['native_share', 'copy_link'])('reports a %s share with the same props on both events', (channel) => {
        mockChannel = channel
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" source="points_page" />)

        fireEvent.click(screen.getByRole('button', { name: 'share' }))

        const props = { source: 'points_page', link_type: 'invite_code', channel }
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_LINK_SHARED, props)
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, props)
    })

    it('names the modal as the source when the caller passes none', () => {
        mockChannel = 'copy_link'
        renderWithIntl(<InviteFriendsModal visible onClose={jest.fn()} username="satoshi" />)

        fireEvent.click(screen.getByRole('button', { name: 'share' }))

        expect(capture).toHaveBeenCalledWith(
            ANALYTICS_EVENTS.INVITE_LINK_SHARED,
            expect.objectContaining({ source: REFERRAL_SOURCES.INVITE_MODAL })
        )
    })
})
