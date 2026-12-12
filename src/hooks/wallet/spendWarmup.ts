/**
 * The reads a wallet spend needs that do not depend on the payment it pays: the live smart-account
 * USDC balance and the account nonce. A Pix payment starts them at the Pay tap, beside the provider's
 * open call, so the passkey prompt does not wait for them after the open answers (TASK-25863).
 *
 * Reads only: no signature, no send, no prompt. Each consumer uses a warm-up only when
 * `isSpendWarmupUsable` says so, and reads again as before otherwise.
 */

export interface SpendWarmup {
    /** The kernel client the reads were made for. A rebuilt client is another signer: never use it for one. */
    client: object
    /** When the reads started, on this device's clock, in ms. */
    startedAt: number
    /** The live smart-account USDC balance, or undefined when the read failed. Never rejects. */
    smartBalance: Promise<bigint | undefined>
    /** The account nonce, or undefined when the read failed. Never rejects. */
    nonce: Promise<bigint | undefined>
}

/** Past this age the reads are made again: the user may have waited on a notice while the chain moved. */
export const SPEND_WARMUP_MAX_AGE_MS = 10_000

/** Whether a send that signs with `client` may use the warm-up: made for exactly that client, at most 10 s ago. */
export function isSpendWarmupUsable(
    warmup: SpendWarmup | null | undefined,
    client: object,
    now: number = Date.now()
): warmup is SpendWarmup {
    if (!warmup || warmup.client !== client) return false
    const age = now - warmup.startedAt
    // a clock that went back proves no age
    return age >= 0 && age <= SPEND_WARMUP_MAX_AGE_MS
}
