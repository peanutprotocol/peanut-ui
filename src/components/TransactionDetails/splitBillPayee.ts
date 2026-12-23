import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'

/**
 * The payee's name on its way from "Split this bill" to the request screen,
 * for a payment whose link must not name them (TASK-26213). Session storage
 * keyed by the user, never the URL (design.md § state).
 *
 * One slot per user. The link carries the slot's `id`, which says nothing
 * about the payment, so a name is only ever read by the split it was left for.
 * The request screen clears it once read, and logout clears what is left.
 */
interface SplitPayeeDraft {
    id: string
    name: string
}

const draftKey = (userId: string) => `peanut:split-bill-payee:${userId}`

/** Leaves the name for the next split, in place of any earlier one, and returns the id its link carries. */
export function leaveSplitPayee(userId: string, name: string): string {
    const draft: SplitPayeeDraft = { id: Date.now().toString(36), name }
    writeStoredValue(draftKey(userId), JSON.stringify(draft), 'sessionStorage')
    return draft.id
}

/** The name left for the split `id`, or null. A pure read: the caller clears it after its first render. */
export function peekSplitPayee(userId: string | undefined, id: string | null): string | null {
    if (!userId || !id) return null
    try {
        const draft = JSON.parse(
            readStoredValue(draftKey(userId), 'sessionStorage') ?? 'null'
        ) as SplitPayeeDraft | null
        return draft?.id === id && typeof draft.name === 'string' ? draft.name : null
    } catch {
        return null
    }
}

export function clearSplitPayee(userId: string | undefined): void {
    if (userId) removeStoredValue(draftKey(userId), 'sessionStorage')
}
