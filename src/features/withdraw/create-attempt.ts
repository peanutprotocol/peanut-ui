import type { OfframpQuote, TCreateOfframpRequest } from '@/services/services.types'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'
import type { UsdPayoutSpeedOption } from './usd-payout-speed'

/**
 * One confirmed bank withdrawal whose deposit has not left the wallet: the exact request, its key and
 * the numbers the review showed. A lost answer, a gateway error, a dismissed passkey, a reload or a
 * newly read fee must not turn the next Confirm into a second transfer, so the review keeps showing
 * and sending this one (TASK-26348) until
 * - the API refuses it, or its deposit may have left: the next Confirm is a new withdrawal;
 * - the user changes the amount, the account, the speed or the reference;
 * - it is ATTEMPT_HOLD_MS old: a converted payout was priced at the rate of then.
 *
 * It lives in this tab's session storage, one per user: it holds the reference the user typed, so it
 * never rides in the URL, and it goes at sign-out.
 */
export interface CreateAttempt {
    accountId: string
    /** The amount on the review when it was confirmed (`amountId`). */
    amountId: string
    startedAt: number
    /** Sent again as it is, the idempotency key included. */
    request: TCreateOfframpRequest & { amount: string; idempotencyKey: string }
    reference: string
    /** USD payouts: the speed with the quote that was confirmed. */
    speedOption?: UsdPayoutSpeedOption
    /** EUR, GBP, MXN and COP payouts: the quote that was confirmed. */
    quote?: OfframpQuote
}

/** As long as the API takes a rate for current. */
export const ATTEMPT_HOLD_MS = 5 * 60_000

/** What the user asked for: a sum for the bank, or a total. The same number means two things. */
export const amountId = (typed: { bankReceives: string } | { total: string }): string =>
    'bankReceives' in typed ? `bank:${typed.bankReceives}` : `total:${typed.total}`

const storageKey = (userId: string) => `withdraw-attempt:${userId}`

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

function parse(raw: string | null): CreateAttempt | null {
    if (!raw) return null
    try {
        const value: unknown = JSON.parse(raw)
        if (!isRecord(value) || !isRecord(value.request)) return null
        const texts = [value.accountId, value.amountId, value.reference]
        const sent = [value.request.idempotencyKey, value.request.amount]
        if (![...texts, ...sent].every((field) => typeof field === 'string')) return null
        if (typeof value.startedAt !== 'number') return null
        return value as unknown as CreateAttempt
    } catch {
        return null
    }
}

export const isAttemptOver = (attempt: CreateAttempt, now: number): boolean => now - attempt.startedAt > ATTEMPT_HOLD_MS

/** The withdrawal this tab confirmed and did not finish, or null. */
export function readCreateAttempt(userId: string | undefined, now = Date.now()): CreateAttempt | null {
    if (!userId) return null
    const attempt = parse(readStoredValue(storageKey(userId), 'sessionStorage'))
    return attempt && !isAttemptOver(attempt, now) ? attempt : null
}

export function keepCreateAttempt(userId: string | undefined, attempt: CreateAttempt | null): void {
    if (!userId) return
    if (attempt) writeStoredValue(storageKey(userId), JSON.stringify(attempt), 'sessionStorage')
    else removeStoredValue(storageKey(userId), 'sessionStorage')
}
