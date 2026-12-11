import { activateKycFeature } from '@/app/actions/kyc-feature-activation'
import { paperworkVerificationRestartPath } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { featureReverificationPath } from '@/utils/kyc-reverification'
import { withReturnTo } from '@/utils/return-to.utils'

export type QrUnlockOutcome =
    | { action: 'navigate'; path: string }
    | { action: 'refresh' }
    | { action: 'refused' }
    | { action: 'error' }

/**
 * Shared QR-payment unlock resolution via Smart Paperwork Verification and
 * feature activation (`POST /users/kyc/features/qr/activate`), replacing
 * legacy `POST /users/identity` QR pool starts.
 */
export async function resolveQrUnlock({
    needsRestart,
    identityVerified,
    returnTo,
}: {
    needsRestart: boolean
    identityVerified: boolean
    returnTo?: string | null
}): Promise<QrUnlockOutcome> {
    if (needsRestart) {
        return { action: 'navigate', path: paperworkVerificationRestartPath() }
    }
    const verifyTarget = returnTo ? withReturnTo('/verify', returnTo) : '/verify'
    if (!identityVerified) {
        return { action: 'navigate', path: verifyTarget }
    }
    const result = await activateKycFeature('qr')
    if (result.kind === 'conflict') {
        if ('entry' in result) {
            return { action: 'navigate', path: featureReverificationPath(result.entry, returnTo) }
        }
        if (result.code === 'feature_not_open') {
            return { action: 'refused' }
        }
        if (result.code === 'identity_not_approved') {
            return { action: 'navigate', path: verifyTarget }
        }
        return { action: 'error' }
    }
    if (result.kind === 'report') {
        if (result.report.state === 'refused') return { action: 'refused' }
        if (result.report.state === 'not_requested') return { action: 'error' }
        // Already-verified users stay in the QR gate and refresh capabilities rather than
        // bouncing into /verify (which redirects approved non-paperwork accounts to /home).
        return { action: 'refresh' }
    }
    return { action: 'error' }
}
