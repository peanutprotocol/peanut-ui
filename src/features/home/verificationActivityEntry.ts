import { selectRecentEntries } from '@/components/Home/homeHistory.utils'
import type { ActivityStatusRow } from '@/features/home/homeVerification'

/**
 * A verification row in the Activity list. Like the ID check's row, it sorts by its own time among the
 * payments, so newer activity passes it (TASK-25133, Aleks 30 Nov 2026). A row the API sends without a
 * time gets none: the list sorts an entry without a time below every dated one.
 */
export interface VerificationActivityEntry {
    isVerificationRow: true
    uuid: string
    timestamp?: string
    row: ActivityStatusRow
}

const verificationActivityEntry = (row: ActivityStatusRow): VerificationActivityEntry => ({
    isVerificationRow: true,
    uuid: `verification-${row.kind === 'card' ? 'card' : row.account.currency}`,
    ...(row.since ? { timestamp: row.since } : {}),
    row,
})

export const isVerificationActivityEntry = (entry: object): entry is VerificationActivityEntry =>
    'isVerificationRow' in entry && entry.isVerificationRow === true

/**
 * Merges the verification rows into an Activity list, newest first. Home and the Activity page both
 * call it, so a row sits at the same place on both and stays in Activity for good, as the ID check's
 * row does (TASK-25133).
 *
 * `loadedThroughMs` is the time a paged list is loaded through while an older page can still load. A
 * row at or before it waits, as the page's badge and ID check rows do, so it does not sit at the bottom
 * of a page and jump when the next page loads. A row without a time sorts below every dated entry, so
 * it waits for the last page. `null` means no further page can load. `limit` keeps the newest rows.
 */
export function mergeVerificationRows<T extends { timestamp?: Date | string }>(
    entries: T[],
    rows: ActivityStatusRow[],
    { loadedThroughMs = null, limit = Infinity }: { loadedThroughMs?: number | null; limit?: number } = {}
): Array<T | VerificationActivityEntry> {
    const isLoadedThrough = (since: string | undefined) =>
        loadedThroughMs === null || (since !== undefined && Date.parse(since) > loadedThroughMs)
    const placed = rows.filter((row) => isLoadedThrough(row.since)).map(verificationActivityEntry)
    return selectRecentEntries<T | VerificationActivityEntry>([...entries, ...placed], limit)
}
