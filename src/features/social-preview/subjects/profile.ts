import { isPlausibleUsername } from '@/constants/routes'
import { parsePublicProfile } from '@/services/public-profile'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import type { PreviewSubject } from '../types'

const UNREADABLE: PreviewSubject = { kind: 'unreadable' }
const TIMEOUT_MS = 3000

const profileDecoder = customDecoder('PreviewProfile', (body) => {
    const profile = parsePublicProfile(body)
    return profile.ok ? profile.value : null
})

/**
 * The profile owner behind /<username>, /send/<username> and
 * /request/<username>. Never throws: an unknown handle, a failed or slow
 * lookup gives an unreadable subject, so the crawler gets the site default.
 * The read carries no auth, so the owner's visit and a crawler's visit build
 * the same card (plan section 1.7).
 */
export async function loadProfileSubject(username: string): Promise<PreviewSubject> {
    // a `user@chain` deep link names the same profile
    const handle = username.split(/%40|@/)[0].trim().toLowerCase()
    // an address, ENS name or stray path segment is no Peanut profile; skip the API
    if (!isPlausibleUsername(handle)) return UNREADABLE
    try {
        const response = await serverFetch(`/users/username/${encodeURIComponent(handle)}`, {
            method: 'GET',
            includeAuth: false,
            timeoutMs: TIMEOUT_MS,
            signal: AbortSignal.timeout(TIMEOUT_MS),
            // the default card is the designed answer to a failed read
            callerReportsFailures: true,
        })
        const profile = await decodeApiResponse(response, profileDecoder, {
            route: '/users/username/{username}',
            method: 'GET',
            fallbackMessage: 'The profile has the wrong shape.',
        })
        if (!profile.ok) return UNREADABLE
        const { username: name, initiatorLocale } = profile.data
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
