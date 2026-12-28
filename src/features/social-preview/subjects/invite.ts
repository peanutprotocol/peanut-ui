import { findSharedBadge, sharedBadgeCode } from '@/components/Badges/badge.utils'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'
import { usersApi, type ApiUser } from '@/services/users'
import { toInviteCode } from '@/utils/invite-code.utils'
import { validateInviteCode } from '@/app/actions/invites'
import { badgeArtKey } from '../badge-art'
import { toCardLocale } from '../language'
import type { CardLocale, PreviewSubject } from '../types'
import { READ_TIMEOUT_MS, UNREADABLE } from './read'

/*
 * The subject of an invite link (/invite?code=<code>&badge=<code>). The API
 * resolves the code first: it owns legacy codes and says which codes belong to
 * the company account, whose link is nobody's personal invitation. One public
 * read of the inviter's profile then gives the name, the inviter's language and
 * the badges they hold. Referral-offer eligibility does not determine the card.
 * Plan section 1.7.
 *
 * Never throws: an unknown code, a failed or slow read gives `unreadable`,
 * which draws the English site default (D-A). A failure other than "no such
 * code" is logged, so a preview deploy shows why its card fell back.
 */

type Profile = Pick<ApiUser, 'username' | 'badges' | 'initiatorLocale'>
/** Reads a public profile; `language` asks the API for its badge names in that card language. */
export type ProfileReader = (username: string, signal: AbortSignal, language?: CardLocale) => Promise<Profile>

// no session: the owner's visit and a crawler's visit must build the same card
const readPublicProfile: ProfileReader = (username, signal, language) =>
    usersApi.getByUsername(username, {
        includeAuth: false,
        signal,
        ...(language ? { headers: { 'Accept-Language': language } } : {}),
    })

export type InviteParams = { code?: string | null; badge?: string | null; demoBadges?: string | null }

export async function loadInviteSubject(
    { code, badge, demoBadges }: InviteParams,
    read: ProfileReader = readPublicProfile
): Promise<PreviewSubject> {
    const inviteCode = code ? toInviteCode(code) : ''
    if (!inviteCode) return UNREADABLE
    const sharedCode = sharedBadgeCode(badge)
    // one budget for every read below, so a slow API holds the page once, not once per read
    const signal = AbortSignal.timeout(READ_TIMEOUT_MS)

    const { data: invite, error, status } = await validateInviteCode(inviteCode, undefined, signal)
    // links on our own pages carry the company account's code: no person invited the reader
    if (invite?.isSystemInvite) return { kind: 'app' }
    if (!invite?.onboardingResolved || !invite.username) {
        // 400: no such code
        if (error && status !== 400)
            console.warn('social preview: invite lookup failed, drawing the site default', error)
        return UNREADABLE
    }
    let profile: Profile
    try {
        profile = await read(invite.username, signal)
    } catch (error) {
        console.warn('social preview: invite lookup failed, drawing the site default', error)
        return UNREADABLE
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
            : ((await localizedName(read, signal, profile.username, held.code, language)) ?? held.name)
    return { ...subject, badge: { code: held.code, name, art } }
}

// the first read answers in English (the server sends no app language); a failed second read keeps that name
async function localizedName(
    read: ProfileReader,
    signal: AbortSignal,
    username: string,
    code: string,
    language: CardLocale
): Promise<string | null> {
    try {
        return findSharedBadge((await read(username, signal, language)).badges, code)?.name ?? null
    } catch {
        return null
    }
}
