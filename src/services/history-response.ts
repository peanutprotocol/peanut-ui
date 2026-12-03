import type { HistoryEntry, HistoryUserRole } from '@/utils/history.utils'
import { isRecord } from '@/utils/is-record'

// Keep type-only import of history.utils to avoid a runtime cycle
// (history.utils -> transactionTransformer -> useTransactionHistory -> history-response).
const HISTORY_USER_ROLES: ReadonlySet<string> = new Set<HistoryUserRole>(['SENDER', 'RECIPIENT', 'BOTH', 'NONE'])
// Supported wire status vocabulary across EHistoryStatus and mapEntryStatusToUiStatus.
const HISTORY_STATUSES: ReadonlySet<string> = new Set([
    'STARTING',
    'ACTIVE',
    'WAITING',
    'PAUSED',
    'COMPLETED',
    'CANCELLED',
    'EXPIRED',
    'FAILED',
    'NEW',
    'PENDING',
    'SIGNED',
    'PROCESSING',
    'SUCCESSFUL',
    'PAID',
    'APPROVED',
    'CLAIMING',
    'CLAIMED',
    'AWAITING_FUNDS',
    'IN_REVIEW',
    'FUNDS_RECEIVED',
    'PAYMENT_SUBMITTED',
    'PAYMENT_PROCESSED',
    'UNDELIVERABLE',
    'RETURNED',
    'REFUNDED',
    'CANCELED',
    'ERROR',
    'OPEN',
    'CLOSED',
    'creating',
    'completed',
    'approved',
    'pending',
    'processing',
    'refunded',
    'canceled',
    'cancelled',
    'failed',
    'expired',
    'soon',
])
const NUMERIC_WIRE_AMOUNT = /^-?\d+(?:\.\d+)?$/

/** A page of GET /users/history, before its entries are completed for display. */
export type HistoryPage = {
    entries: HistoryEntry[]
    cursor?: string
    hasMore: boolean
}

function isHistoryAccount(value: unknown): boolean {
    return (
        isRecord(value) &&
        typeof value.identifier === 'string' &&
        typeof value.type === 'string' &&
        typeof value.isUser === 'boolean'
    )
}

/**
 * Validate a single history entry from GET /history/:id before passing it to
 * `completeHistoryEntry`. Rejects `{}` and unparseable timestamps so malformed
 * 200 responses surface as contract failures rather than broken receipts.
 */
export function parseHistoryEntry(value: unknown): HistoryEntry | null {
    if (!isRecord(value)) return null
    if (
        typeof value.uuid !== 'string' ||
        value.uuid.length === 0 ||
        value.type !== 'TRANSACTION_INTENT' ||
        typeof value.status !== 'string' ||
        !HISTORY_STATUSES.has(value.status) ||
        typeof value.amount !== 'string' ||
        !NUMERIC_WIRE_AMOUNT.test(value.amount) ||
        !Number.isFinite(Number(value.amount)) ||
        typeof value.userRole !== 'string' ||
        !HISTORY_USER_ROLES.has(value.userRole)
    ) {
        return null
    }
    const validTimestamp =
        (value.timestamp instanceof Date && !Number.isNaN(value.timestamp.getTime())) ||
        (typeof value.timestamp === 'string' && !Number.isNaN(Date.parse(value.timestamp)))
    if (!validTimestamp) return null
    if (!isRecord(value.extraData) || typeof value.extraData.kind !== 'string' || value.extraData.kind.length === 0) {
        return null
    }
    if (value.recipientAccount !== undefined && !isHistoryAccount(value.recipientAccount)) return null
    if (value.senderAccount !== undefined && !isHistoryAccount(value.senderAccount)) return null
    return value as unknown as HistoryEntry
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
