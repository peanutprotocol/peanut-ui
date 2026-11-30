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

export const verificationActivityEntry = (row: ActivityStatusRow): VerificationActivityEntry => ({
    isVerificationRow: true,
    uuid: `verification-${row.kind === 'card' ? 'card' : row.account.currency}`,
    ...(row.since ? { timestamp: row.since } : {}),
    row,
})

export const isVerificationActivityEntry = (entry: object): entry is VerificationActivityEntry =>
    'isVerificationRow' in entry && entry.isVerificationRow === true
