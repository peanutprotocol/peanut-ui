// tracks whether /users/me has verified a session in the current runtime.
// unlike storage-presence checks (hasNativeSession), this proves the server
// accepted the credential and is cleared synchronously on logout, 401/404, or lock.
let sessionVerified = false

export function hasVerifiedSession(): boolean {
    return sessionVerified
}

export function setSessionVerified(verified: boolean): void {
    sessionVerified = verified
}
