import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'

/**
 * The destination of a Manteca withdrawal to an account the user typed and did not save, kept so the
 * recovery of a lost answer can match the booked row, as it does for a saved account. The hold's key
 * names no destination (`mantecaWithdrawIntent`): a CBU, alias or Pix key is personal data. So this
 * lives in session storage only, never local storage or the URL, and goes with the tab. It is tied to
 * the order the send pays, so it never names another send's destination. A tab without it reads
 * nothing, and the hold waits as before.
 */
type UnsavedDestination = { orderId: string; destination: string }

const key = (userId: string) => `peanut:mantecaUnsavedWithdrawDestination:${userId}`

export function rememberUnsavedWithdrawDestination(
    userId: string | undefined,
    orderId: string,
    destination: string
): void {
    if (!userId) return
    const entry: UnsavedDestination = { orderId, destination }
    writeStoredValue(key(userId), JSON.stringify(entry), 'sessionStorage')
}

/** The destination this tab sent `orderId` to, if it sent it to an unsaved account. */
export function recallUnsavedWithdrawDestination(userId: string | undefined, orderId: string): string | null {
    if (!userId || !orderId) return null
    try {
        const entry = JSON.parse(readStoredValue(key(userId), 'sessionStorage') ?? 'null') as UnsavedDestination | null
        return entry?.orderId === orderId && typeof entry.destination === 'string' ? entry.destination : null
    } catch {
        return null
    }
}

export function forgetUnsavedWithdrawDestination(userId: string | undefined): void {
    if (userId) removeStoredValue(key(userId), 'sessionStorage')
}
