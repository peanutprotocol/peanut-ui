import { isPlausibleUsername } from '@/constants/routes'
import { parsePublicProfile } from '@/services/public-profile'
import type { PreviewSubject } from '../types'
import { readPublic, UNREADABLE } from './read'

const parseProfile = (body: unknown) => {
    const profile = parsePublicProfile(body)
    return profile.ok ? profile.value : null
}

/**
 * The profile owner behind /<username>, /send/<username> and
 * /request/<username>. Never throws: an unknown handle, a failed or slow
 * lookup gives an unreadable subject, so the crawler gets the site default.
 */
export async function loadProfileSubject(username: string): Promise<PreviewSubject> {
    // a `user@chain` deep link names the same profile
    const handle = username.split(/%40|@/)[0].trim().toLowerCase()
    // an address, ENS name or stray path segment is no Peanut profile; skip the API
    if (!isPlausibleUsername(handle)) return UNREADABLE
    try {
        const profile = await readPublic(
            '/users/username/{username}',
            `/users/username/${encodeURIComponent(handle)}`,
            parseProfile
        )
        if (!profile) return UNREADABLE
        const { username: name, initiatorLocale } = profile
        // initiatorLocale arrives with peanut-api-ts#2550; until then the card is English
        return {
            kind: 'profile',
            person: { name },
            initiatorLocale: typeof initiatorLocale === 'string' ? initiatorLocale : null,
        }
    } catch {
        return UNREADABLE
    }
}
