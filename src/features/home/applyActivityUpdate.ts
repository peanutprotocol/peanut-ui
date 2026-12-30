import { TRANSACTIONS } from '@/constants/query.consts'
import type { HistoryEntry, HistoryResponse } from '@/hooks/useTransactionHistory'
import type { InfiniteData, QueryClient } from '@tanstack/react-query'

export const ACTIVITY_PAGE_SIZE = 20

export function applyActivityUpdate(queryClient: QueryClient, completedEntry: HistoryEntry) {
    const key = [TRANSACTIONS, 'infinite', { limit: ACTIVITY_PAGE_SIZE }]
    const data = queryClient.getQueryData<InfiniteData<HistoryResponse>>(key)
    if (data?.pages.some((page) => page.entries.some((entry) => entry.uuid === completedEntry.uuid))) {
        // A repeated ID can be settlement or a reversal. Ask the server
        // for the full row, including any changes to the receipt.
        void queryClient.invalidateQueries({ queryKey: key, exact: true })
    } else if (data?.pages.length) {
        const [head, ...older] = data.pages
        queryClient.setQueryData<InfiniteData<HistoryResponse>>(key, {
            ...data,
            pages: [{ ...head, entries: [completedEntry, ...head.entries] }, ...older],
        })
    }
}
