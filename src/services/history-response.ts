import type { HistoryEntry } from '@/utils/history.utils'
import { isRecord } from '@/utils/is-record'

/** A page of GET /users/history, before its entries are completed for display. */
export type HistoryPage = {
    entries: HistoryEntry[]
    cursor?: string
    hasMore: boolean
}

/**
 * The body of GET /users/history, or null when it does not have that shape.
 * `response.json()` is untyped: without this check a body whose `entries` was
 * not an array crashed the history query on `entries.map` (PEANUT-UI-V2T).
 *
 * Each entry must be an object with a string `uuid`, the field every reader
 * keys on; the rest of an entry stays as the API sent it.
 */
export function parseHistoryPage(value: unknown): HistoryPage | null {
    if (!isRecord(value) || !Array.isArray(value.entries) || typeof value.hasMore !== 'boolean') return null
    if (value.cursor !== undefined && value.cursor !== null && typeof value.cursor !== 'string') return null
    for (const entry of value.entries) {
        if (!isRecord(entry) || typeof entry.uuid !== 'string') return null
    }
    return {
        entries: value.entries as HistoryEntry[],
        hasMore: value.hasMore,
        ...(typeof value.cursor === 'string' ? { cursor: value.cursor } : {}),
    }
}
