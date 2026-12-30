import { API_ERROR_CODES } from '@/services/api-error'

/**
 * Which sentence a failed claim gets, from the wire discriminant rather than
 * the backend's own words.
 *
 * The API answers in English in every locale, and that text used to be
 * rendered verbatim under a localized title. The code (and, where the refusal
 * carries none, the status) decides the sentence; the raw message stays for
 * Sentry and the analytics event.
 */
export type ClaimErrorKey =
    | 'notAvailable'
    | 'accountLimit'
    | 'residenceRestricted'
    | 'providerRefused'
    | 'tooManyAttempts'
    | 'refused'
    | 'generic'

const BY_CODE: Record<string, ClaimErrorKey> = {
    DEPOSIT_ACCOUNTS_NOT_AVAILABLE: 'notAvailable',
    DEPOSIT_ACCOUNT_LIMIT: 'accountLimit',
    // the provider answered the create and said no: nothing was opened, and a
    // bare retry is refused again
    DEPOSIT_ACCOUNT_PROVIDER_REFUSED: 'providerRefused',
}

/**
 * The failures a retry alone may never clear, so the screen also offers a
 * person. `generic` is left out on purpose: a timeout or a 5xx is worth one
 * more tap before a support ticket.
 */
const OFFERS_SUPPORT: ReadonlySet<ClaimErrorKey> = new Set([
    'accountLimit',
    'providerRefused',
    'refused',
    // after the first approval only support changes the residence (TASK-25678)
    'residenceRestricted',
])

export function claimErrorKey(code: string | undefined, status: number | undefined): ClaimErrorKey {
    const known = code ? BY_CODE[code] : undefined
    if (known) return known
    // The residence refusal is the one that sends no code: every Bridge money
    // route answers it as a bare 403 (`blockBridgeForRestrictedResidence`).
    if (status === 403) return 'residenceRestricted'
    // more than ten claims in a minute; waiting is the whole fix
    if (status === 429) return 'tooManyAttempts'
    // A 409 with no code is most often a claim still in flight on another
    // corridor, which clears by itself. The same shape also carries refusals
    // that never clear (an account no longer active, a currency not enabled),
    // so the sentence leads with trying again and names support for when that
    // fails. "Try again in a moment" alone sent users with a dead claim round
    // the same button.
    if (status === 409) return 'refused'
    return 'generic'
}

export function claimErrorOffersSupport(key: ClaimErrorKey): boolean {
    return OFFERS_SUPPORT.has(key)
}

/** The provider said no and says it again to the same tap, so the screen offers a person and no retry. */
export function claimRefusedForGood(key: ClaimErrorKey): boolean {
    return key === 'providerRefused'
}

/** The provider has not said yet whether it opened the account. The same tap settles it a few minutes later. */
export function claimStillWaiting(code: string | undefined): boolean {
    return code === API_ERROR_CODES.DEPOSIT_ACCOUNT_CLAIM_IN_FLIGHT
}

/**
 * The rail is paused for everyone, not refused for this user: the claim screen
 * says so with the paused copy and offers no retry, since none can pass until
 * the rail reopens.
 */
export function claimRailPaused(code: string | undefined): boolean {
    return code === API_ERROR_CODES.RAIL_PAUSED
}
