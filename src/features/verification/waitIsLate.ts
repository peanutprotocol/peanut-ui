/**
 * A review or a set-up older than this reads as late, and the screen offers support. Production's Payments
 * page escalated an ID check in review after 7 days (MoneySettings, before Release 171).
 */
export const WAIT_LATE_AFTER_MS = 7 * 24 * 60 * 60 * 1000

/** `since` is when the wait started or last changed (ISO); absent or unreadable reads as not late. */
export function waitIsLate(since: string | null | undefined, now: number = Date.now()): boolean {
    const sinceMs = since ? Date.parse(since) : NaN
    return Number.isFinite(sinceMs) && now - sinceMs > WAIT_LATE_AFTER_MS
}
