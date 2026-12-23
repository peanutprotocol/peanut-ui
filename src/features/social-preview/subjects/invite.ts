import { findSharedBadge, sharedBadgeCode } from '@/components/Badges/badge.utils'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'
import { usersApi, type ApiUser } from '@/services/users'
import { toInviteCode } from '@/utils/invite-code.utils'
import { validateInviteCode } from '@/app/actions/invites'
import { badgeArtKey } from '../badge-art'
import { toCardLocale } from '../language'
import type { CardLocale, PreviewSubject } from '../types'

/*
 * The subject of an invite link (/invite?code=<username>&badge=<code>). One
 * public read of the inviter's profile gives the name, the inviter's language
 * and the badges they hold. Legacy codes use POST /invites/validate only
 * after the direct profile is not found; the API owns legacy-code resolution.
 * Referral-offer eligibility does not determine the card. Plan section 1.7.
 *
 * Never throws: an unknown code, a failed or slow read gives `unreadable`,
 * which draws the English site default (D-A). A failure other than "no such
 * user" is logged, so a preview deploy shows why its card fell back.
 */

const LOOKUP_TIMEOUT_MS = 3000
const UNKNOWN_HANDLE = new Set([400, 404])

type Profile = Pick<ApiUser, 'username' | 'badges' | 'initiatorLocale'>
/** Reads a public profile; `language` asks the API for its badge names in that card language. */
export type ProfileReader = (username: string, language?: CardLocale) => Promise<Profile>

// no session: the owner's visit and a crawler's visit must build the same card
const readPublicProfile: ProfileReader = (username, language) =>
    usersApi.getByUsername(username, {
        includeAuth: false,
        timeoutMs: LOOKUP_TIMEOUT_MS,
        ...(language ? { headers: { 'Accept-Language': language } } : {}),
    })

export type InviteParams = { code?: string | null; badge?: string | null; demoBadges?: string | null }

export async function loadInviteSubject(
    { code, badge, demoBadges }: InviteParams,
    read: ProfileReader = readPublicProfile
): Promise<PreviewSubject> {
    const username = code ? toInviteCode(code) : ''
    // encoding keeps a slash inside the segment, but a bare dot segment would still climb the api path
    if (!username || username === '.' || username === '..') return { kind: 'unreadable' }
    const sharedCode = sharedBadgeCode(badge)

    let profile: Profile
    try {
        profile = await read(username)
    } catch (error) {
        // staging answers an unknown handle with 400, the route's contract with 404: both are not failures.
        // The status is read off the error: in the built server `instanceof ApiError` missed a 400 (boat run)
        if (!UNKNOWN_HANDLE.has((error as { status?: unknown } | null)?.status as number)) {
            console.warn('social preview: invite lookup failed, drawing the site default', error)
            return { kind: 'unreadable' }
        }
        const { data } = await validateInviteCode(code!, undefined, LOOKUP_TIMEOUT_MS)
        // Campaign attribution can resolve to the system user; it is not a personal invitation.
        const resolved = data?.username ? toInviteCode(data.username) : ''
        if (!resolved || resolved === username || resolved === 'squirrel' || resolved === '.' || resolved === '..') {
            return { kind: 'unreadable' }
        }
        try {
            profile = await read(resolved)
        } catch {
            return { kind: 'unreadable' }
        }
    }

    const initiatorLocale = profile.initiatorLocale ?? null
    const subject = { kind: 'invite', inviter: { name: profile.username }, initiatorLocale } as const
    // captures need a badge card from an inviter without badges, so dev and preview builds may swap in
    // the demo user's badges. Only the badge list: the inviter is still the real profile, so a link
    // cannot name someone who does not exist. DEV_TOOLS_ENABLED is false on a production build.
    if (DEV_TOOLS_ENABLED && demoBadges === 'true') {
        const { DEMO_USER } = await import('@/constants/demo-data')
        const held = findSharedBadge(DEMO_USER.user.badges, sharedCode)
        const art = badgeArtKey(held?.icon)
        return held && art ? { ...subject, badge: { code: held.code, name: held.name, art } } : subject
    }
    // a badge shows only when the inviter's public profile lists it and it has not ended,
    // so a link cannot claim a badge the inviter does not hold
    const held = findSharedBadge(profile.badges, sharedCode)
    // the card draws only SVG or PNG art from the API, so a badge without it keeps the plain invite card
    const art = badgeArtKey(held?.icon)
    if (!held || !art) return subject
    const language = toCardLocale(initiatorLocale) ?? 'en'
    const name =
        language === 'en'
            ? held.name
            : ((await localizedName(read, profile.username, held.code, language)) ?? held.name)
    return { ...subject, badge: { code: held.code, name, art } }
}

// the first read answers in English (the server sends no app language); a failed second read keeps that name
async function localizedName(
    read: ProfileReader,
    username: string,
    code: string,
    language: CardLocale
): Promise<string | null> {
    try {
        return findSharedBadge((await read(username, language)).badges, code)?.name ?? null
    } catch {
        return null
    }
}
