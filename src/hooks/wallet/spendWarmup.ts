/**
 * The reads a wallet spend needs that do not depend on the payment it pays: the live smart-account
 * USDC balance and the account nonce. A Pix payment starts them at the Pay tap, beside the provider's
 * open call, so the passkey prompt does not wait for them after the open answers (TASK-25863).
 *
 * Reads only: no signature, no send, no prompt. Each consumer takes a warm read through
 * `takeWarmRead`, and reads again as before when it answers `undefined`.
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

/** The answers of the reads `readNow` started, once each settled. */
const answers = new WeakMap<Promise<unknown>, { value: unknown }>()

/** Starts a read now. A failure, or a throw before it starts, is `undefined`: the caller reads it again. */
export function readNow<T>(read: () => Promise<T>): Promise<T | undefined> {
    let started: Promise<T | undefined>
    try {
        started = read().catch(() => undefined)
    } catch {
        started = Promise.resolve(undefined)
    }
    void started.then((value) => answers.set(started, { value }))
    return started
}

/**
 * The answer of a read `readNow` started, when it has already settled, else null. It never waits, so a
 * check can run on a read that is in and leave one that is not for later.
 */
export function answeredRead<T>(read: Promise<T>): { value: T } | null {
    return (answers.get(read) as { value: T } | undefined) ?? null
}

/**
 * A read that a check after the signature waits on: the tap's own where the warm-up is usable for
 * `client`, else one started now. It answers what the account held at the tap or later, never before.
 */
export function readFromTap(
    warmup: SpendWarmup | null | undefined,
    client: object,
    read: 'smartBalance' | 'nonce',
    live: () => Promise<bigint>
): Promise<bigint | undefined> {
    return isSpendWarmupUsable(warmup, client) ? warmup[read] : readNow(live)
}

/**
 * The warm `read` for a send that signs with `client`, or `undefined` when the caller must read it live.
 * The warm-up must be usable before the read is awaited and again once it settled: a read that answers
 * after the 10 s may describe the account as it was at the tap, and a card sweep may have changed it since.
 */
export async function takeWarmRead(
    warmup: SpendWarmup,
    client: object,
    read: 'smartBalance' | 'nonce'
): Promise<bigint | undefined> {
    if (!isSpendWarmupUsable(warmup, client)) return undefined
    const value = await warmup[read]
    return isSpendWarmupUsable(warmup, client) ? value : undefined
}
