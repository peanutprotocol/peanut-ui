import { LOGO } from '@/assets/brand'
import { ANALYTICS_EVENTS, type ReferralSource, type ShareChannel } from '@/constants/analytics.consts'
import { PEANUT_API_URL } from '@/constants/general.consts'
import { generateInviteCodeLink } from '@/utils/general.utils'
import { appBaseUrl } from '@/utils/url.utils'
import posthog from 'posthog-js'
import { captureShareEvent } from '@/utils/share-events.utils'

// badge art is served only from the api's own badge art route; arbitrary
// remote, data, traversal, query, and fragment urls never reach an image renderer
export const ESCAPED_API_URL = PEANUT_API_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const SAFE_BADGE_ICON_URL = new RegExp(
    `^${ESCAPED_API_URL}/badges/art/[A-Za-z0-9][A-Za-z0-9._-]*\\.(?:svg|png|webp|avif)$`
)

/** return a safe api badge art url, or null when missing or outside the api art route */
export function safeBadgeIconUrl(iconUrl?: string | null): string | null {
    return iconUrl && SAFE_BADGE_ICON_URL.test(iconUrl) ? iconUrl : null
}

/** prefer safe backend presentation; fall back to generic peanut artwork */
export function getBadgeIcon(_code?: string, iconUrl?: string | null): string {
    return safeBadgeIconUrl(iconUrl) || LOGO.src
}

/** Backend names are authoritative; unknown/legacy responses remain readable. */
export function getBadgeDisplayName(code?: string, name?: string | null): string {
    return name?.trim() || code || 'Badge'
}

// share text is:
//   <first-person brag>\n\nJoin me on Peanut: <profileUrl>
// profileUrl is the sharer's own public profile — it showcases their badges and
// carries the join cta.
export function getBadgeShareText(
    _code: string | undefined,
    displayName: string,
    profileUrl: string,
    localized?: { locale: string; localizedFallback: string; shareLine?: string | null; joinLine?: string }
): string {
    const shareLine = localized?.shareLine?.trim()
    if (shareLine && localized?.joinLine) return `${shareLine}\n\n${localized.joinLine}`
    if (localized && localized.locale !== 'en') return localized.localizedFallback

    const brag = `I just unlocked the "${displayName}" badge on Peanut 🥜`
    return `${brag}\n\nJoin me on Peanut: ${profileUrl}`
}

/** No local copy fallback: descriptions are owned by the backend catalog. */
export function getBadgeDescription(description?: string | null): string | null {
    return description?.trim() || null
}

// a label only: nothing awards a badge from this parameter
export const SHARED_BADGE_PARAM = 'badge'

const BADGE_CODE = /^[A-Z][A-Z0-9_]{0,49}$/

export function sharedBadgeCode(value: string | null | undefined): string | null {
    const code = value?.trim().toUpperCase()
    return code && BADGE_CODE.test(code) ? code : null
}

type PublicBadge = {
    code: string
    name: string
    publicDescription?: string | null
    iconUrl: string | null
    isActive?: boolean
}
export type SharedBadge = { code: string; name: string; icon: string }

// a badge shows only when the inviter's public profile lists it and it has not ended, so a
// link cannot claim a badge the inviter does not hold; the api leaves hidden badges out.
// a missing isActive counts as active, for profiles served before the api sends it.
export function findSharedBadge(badges: readonly PublicBadge[] | undefined, code: string | null): SharedBadge | null {
    if (!code) return null
    const badge = badges?.find((held) => held.code === code)
    const name = badge?.name?.trim()
    if (!badge || !name || badge.isActive === false) return null
    return {
        code,
        name,
        icon: getBadgeIcon(code, badge.iconUrl),
    }
}

// The sharer's own invite link, so a guest signup credits them.
// `generateInviteCodeLink` has no null guard — the ternary is load-bearing.
export function getBadgeShareLink(
    username: string | null | undefined,
    source: ReferralSource,
    origin?: string,
    badgeCode?: string
): string {
    if (!username) return appBaseUrl(origin)
    const inviteLink = generateInviteCodeLink(username, source, origin).inviteLink
    if (!badgeCode) return inviteLink
    const url = new URL(inviteLink)
    url.searchParams.set(SHARED_BADGE_PARAM, badgeCode.toLowerCase())
    return url.toString()
}

// link_type reports what the share ACTUALLY carried: without a username the
// link degrades to the bare origin, which is not an invite code.
const shareLinkType = (username: string | null | undefined) => (username ? 'invite_code' : 'none')

// One wire contract for both badge surfaces — add properties here, not at the
// call sites.
export function captureBadgeShareShown(
    source: string,
    username: string | null | undefined,
    badgeCode: string | undefined
): void {
    posthog.capture(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
        source,
        link_type: shareLinkType(username),
        badge_code: badgeCode ?? null,
    })
}

export function captureBadgeShare(
    source: string,
    username: string | null | undefined,
    badgeCode: string | undefined,
    channel: ShareChannel
): void {
    const properties = { source, link_type: shareLinkType(username), badge_code: badgeCode ?? null, channel }
    captureShareEvent(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, properties)
    captureShareEvent(ANALYTICS_EVENTS.INVITE_LINK_SHARED, properties)
}
