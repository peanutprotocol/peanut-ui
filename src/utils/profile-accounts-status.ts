/**
 * Whether the profile's account list is the user's own. The profile saved on the device
 * (queryPersistence) holds only the wallet row, so the list counts only after /users/me answered
 * in this session. A failed read leaves the saved copy: that is `failed`, never "no accounts".
 */
export type ProfileAccountsStatus = 'loading' | 'failed' | 'ready'

export function profileAccountsStatus(auth: { isUserConfirmed: boolean; isUserLive: boolean }): ProfileAccountsStatus {
    if (auth.isUserLive) return 'ready'
    return auth.isUserConfirmed ? 'failed' : 'loading'
}
