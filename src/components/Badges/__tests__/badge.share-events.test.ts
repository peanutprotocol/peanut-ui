import posthog from 'posthog-js'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import { captureBadgeShare } from '../badge.utils'

jest.mock('posthog-js', () => ({ __esModule: true, default: { capture: jest.fn() } }))

const capture = posthog.capture as jest.Mock

beforeEach(() => capture.mockClear())

// both badge drawers hand their share hook's channel to this one function
describe('captureBadgeShare', () => {
    it.each(['native_share', 'copy_link'] as const)('sends the %s channel on both share events', (channel) => {
        captureBadgeShare(REFERRAL_SOURCES.BADGE_UNLOCK, 'satoshi', 'FIRST_INVITE', channel)

        const props = {
            source: REFERRAL_SOURCES.BADGE_UNLOCK,
            link_type: 'invite_code',
            badge_code: 'FIRST_INVITE',
            channel,
        }
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, props)
        expect(capture).toHaveBeenCalledWith(ANALYTICS_EVENTS.INVITE_LINK_SHARED, props)
    })
})
