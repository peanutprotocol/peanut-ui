import posthog from 'posthog-js'
import { ANALYTICS_EVENTS, type ShareChannel } from '@/constants/analytics.consts'

export type ShareEvent =
    | typeof ANALYTICS_EVENTS.INVITE_LINK_SHARED
    | typeof ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED
    | typeof ANALYTICS_EVENTS.PROFILE_LINK_COPIED
    | typeof ANALYTICS_EVENTS.SEND_LINK_SHARED

export type ShareEventProperties = Record<string, unknown> & { channel: ShareChannel }

/**
 * the one way a share event leaves: the type holds every payload to a channel
 * from SHARE_CHANNELS. share-channels.test.ts fails on a direct capture.
 */
export function captureShareEvent(event: ShareEvent, properties: ShareEventProperties): void {
    posthog.capture(event, properties)
}
