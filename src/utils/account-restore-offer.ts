import { isRecord } from './is-record'

/**
 * What `POST /passkeys/login/verify` adds to its 403 ACCOUNT_DELETED answer when the person deleted the account
 * themselves less than 30 days ago (TASK-26084). Older clients ignore it.
 */
export type AccountRestoreOffer = {
    /** The body of `POST /users/restore`. It expires 10 minutes after the log-in. */
    token: string
    /** ISO 8601 UTC: the last moment a restore works. */
    deadline: string
}

/** The offer in a 403 ACCOUNT_DELETED body, or null. A malformed offer reads as not restorable. */
export function parseAccountRestoreOffer(body: unknown): AccountRestoreOffer | null {
    const restore = isRecord(body) ? body.restore : undefined
    if (!isRecord(restore)) return null
    const { token, deadline } = restore
    if (typeof token !== 'string' || !token) return null
    if (typeof deadline !== 'string' || Number.isNaN(Date.parse(deadline))) return null
    return { token, deadline }
}

/** The offer a deleted-account log-in failure carries, on the capture's error or on the PasskeyError useZeroDev throws. */
export function accountRestoreOfferOf(error: unknown): AccountRestoreOffer | null {
    if (!(error instanceof Error)) return null
    return parseAccountRestoreOffer({ restore: (error as Error & { restore?: unknown }).restore })
}
