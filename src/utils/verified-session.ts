import { getClearEpoch } from '@/utils/auth-token'
import { getLockState, subscribeLockState } from '@/utils/app-lock-state'

// tracks whether /users/me has verified a session in the current runtime.
// unlike storage-presence checks (hasNativeSession), this proves the server
// accepted the credential; it invalidates automatically on clearAuthToken
// (clearEpoch bump) or native app lock (setLockState('locked')).
let verifiedClearEpoch: number | null = null

subscribeLockState(() => {
    if (getLockState() === 'locked') verifiedClearEpoch = null
})

export function hasVerifiedSession(): boolean {
    if (verifiedClearEpoch === null) return false
    if (getLockState() === 'locked' || getClearEpoch() !== verifiedClearEpoch) {
        verifiedClearEpoch = null
        return false
    }
    return true
}

export function setSessionVerified(verified: boolean): void {
    verifiedClearEpoch = verified && getLockState() !== 'locked' ? getClearEpoch() : null
}
