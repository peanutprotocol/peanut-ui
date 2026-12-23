import { apiErrorFromResponse } from '@/services/api-error'
import { serverFetch } from '@/utils/api-fetch'

/** The API's answer to a restore: the account is live, the token is bad or expired, or the account cannot return. */
export type AccountRestoreAnswer = 'restored' | 'invalid-token' | 'not-restorable'

/**
 * `POST /users/restore` (TASK-26084): re-enables a self-deleted account inside its 30-day window. No session exists
 * yet, so the token from the deleted-account log-in is the only credential. A 200 also answers an account that is
 * live already, so a retry is safe. Any other failure throws.
 */
export async function restoreAccount(token: string): Promise<AccountRestoreAnswer> {
    const response = await serverFetch('/users/restore', {
        method: 'POST',
        body: JSON.stringify({ token }),
        includeAuth: false,
        idempotent: true,
        // the body holds the token; the caller reports what failed
        redactTelemetry: true,
        callerReportsFailures: true,
    })
    if (response.ok) return 'restored'
    if (response.status === 401) return 'invalid-token'
    if (response.status === 409) return 'not-restorable'
    throw await apiErrorFromResponse(response, 'Failed to restore the account')
}
