/**
 * Tests for WebSocket duplicate detection in history page
 *
 * Critical test case:
 * - Duplicate transactions should be ignored to prevent showing same transaction twice
 */

import { applyActivityUpdate } from '@/features/home/applyActivityUpdate'
import type { HistoryEntry as AppEntry } from '@/hooks/useTransactionHistory'
import { QueryClient } from '@tanstack/react-query'
import type { InfiniteData } from '@tanstack/react-query'
import { TRANSACTIONS } from '@/constants/query.consts'

// Mock transaction entry type
type HistoryEntry = {
    uuid: string
    type: string
    status: string
    timestamp: string
    amount: string
}

type HistoryResponse = {
    entries: HistoryEntry[]
    hasMore: boolean
}

describe('History Page - WebSocket Duplicate Detection', () => {
    let queryClient: QueryClient

    beforeEach(() => {
        queryClient = new QueryClient({
            defaultOptions: {
                queries: { retry: false },
            },
        })
    })

    const handleNewHistoryEntry = (entry: HistoryEntry) =>
        applyActivityUpdate(queryClient, entry as unknown as AppEntry)

    it.each(['COMPLETED', 'PENDING'])(
        'refreshes a %s row on an older page without duplicating or rewriting it',
        (status) => {
            const key = [TRANSACTIONS, 'infinite', { limit: 20 }]
            const row = { uuid: 'older', status, type: 'SEND', amount: '3', timestamp: '2026-12-01' }
            const pages = [
                { entries: [], hasMore: true },
                { entries: [row], hasMore: false },
            ]
            queryClient.setQueryData(key, { pages, pageParams: [undefined, 'page-two'] })
            handleNewHistoryEntry({ ...row, status: 'COMPLETED', amount: '4' })
            expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
            expect(queryClient.getQueryData<InfiniteData<HistoryResponse>>(key)?.pages).toEqual(pages)
        }
    )

    describe('Duplicate Detection', () => {
        it('should add new transaction when UUID is unique', () => {
            // Setup initial data
            const initialData: InfiniteData<HistoryResponse> = {
                pages: [
                    {
                        entries: [
                            { uuid: 'tx-1', type: 'SEND', status: 'COMPLETED', timestamp: '2025-01-01', amount: '10' },
                            {
                                uuid: 'tx-2',
                                type: 'RECEIVE',
                                status: 'COMPLETED',
                                timestamp: '2025-01-02',
                                amount: '20',
                            },
                        ],
                        hasMore: false,
                    },
                ],
                pageParams: [undefined],
            }

            queryClient.setQueryData([TRANSACTIONS, 'infinite', { limit: 20 }], initialData)

            // Add new unique transaction
            const newEntry: HistoryEntry = {
                uuid: 'tx-3',
                type: 'SEND',
                status: 'COMPLETED',
                timestamp: '2025-01-03',
                amount: '15',
            }

            handleNewHistoryEntry(newEntry)

            // Verify new entry was added
            const updatedData = queryClient.getQueryData<InfiniteData<HistoryResponse>>([
                TRANSACTIONS,
                'infinite',
                { limit: 20 },
            ])

            expect(updatedData?.pages[0].entries).toHaveLength(3)
            expect(updatedData?.pages[0].entries[0].uuid).toBe('tx-3') // Should be prepended
        })

        it('should NOT add transaction when UUID already exists (duplicate)', () => {
            // Setup initial data
            const initialData: InfiniteData<HistoryResponse> = {
                pages: [
                    {
                        entries: [
                            { uuid: 'tx-1', type: 'SEND', status: 'COMPLETED', timestamp: '2025-01-01', amount: '10' },
                            {
                                uuid: 'tx-2',
                                type: 'RECEIVE',
                                status: 'COMPLETED',
                                timestamp: '2025-01-02',
                                amount: '20',
                            },
                        ],
                        hasMore: false,
                    },
                ],
                pageParams: [undefined],
            }

            queryClient.setQueryData([TRANSACTIONS, 'infinite', { limit: 20 }], initialData)

            // Try to add duplicate transaction
            const duplicateEntry: HistoryEntry = {
                uuid: 'tx-1', // Same UUID as first entry!
                type: 'SEND',
                status: 'COMPLETED',
                timestamp: '2025-01-03',
                amount: '15',
            }

            handleNewHistoryEntry(duplicateEntry)

            // Verify entry was NOT added
            const updatedData = queryClient.getQueryData<InfiniteData<HistoryResponse>>([
                TRANSACTIONS,
                'infinite',
                { limit: 20 },
            ])

            expect(updatedData?.pages[0].entries).toHaveLength(2) // Still only 2 entries
            expect(updatedData?.pages[0].entries[0].uuid).toBe('tx-1') // Original entry unchanged

            expect(queryClient.getQueryState([TRANSACTIONS, 'infinite', { limit: 20 }])?.isInvalidated).toBe(true)
        })

        it('should handle multiple pages correctly', () => {
            // Setup with multiple pages
            const initialData: InfiniteData<HistoryResponse> = {
                pages: [
                    {
                        entries: [
                            { uuid: 'tx-1', type: 'SEND', status: 'COMPLETED', timestamp: '2025-01-01', amount: '10' },
                        ],
                        hasMore: true,
                    },
                    {
                        entries: [
                            {
                                uuid: 'tx-2',
                                type: 'RECEIVE',
                                status: 'COMPLETED',
                                timestamp: '2025-01-02',
                                amount: '20',
                            },
                        ],
                        hasMore: false,
                    },
                ],
                pageParams: [undefined, 'cursor-1'],
            }

            queryClient.setQueryData([TRANSACTIONS, 'infinite', { limit: 20 }], initialData)

            // Add new entry
            const newEntry: HistoryEntry = {
                uuid: 'tx-3',
                type: 'SEND',
                status: 'COMPLETED',
                timestamp: '2025-01-03',
                amount: '15',
            }

            handleNewHistoryEntry(newEntry)

            const updatedData = queryClient.getQueryData<InfiniteData<HistoryResponse>>([
                TRANSACTIONS,
                'infinite',
                { limit: 20 },
            ])

            // Only first page should be modified
            expect(updatedData?.pages[0].entries).toHaveLength(2)
            expect(updatedData?.pages[1].entries).toHaveLength(1) // Second page unchanged
            expect(updatedData?.pages[0].entries[0].uuid).toBe('tx-3')
        })

        it('should handle empty pages gracefully', () => {
            // Setup with empty first page
            const initialData: InfiniteData<HistoryResponse> = {
                pages: [
                    {
                        entries: [],
                        hasMore: false,
                    },
                ],
                pageParams: [undefined],
            }

            queryClient.setQueryData([TRANSACTIONS, 'infinite', { limit: 20 }], initialData)

            // Add new entry
            const newEntry: HistoryEntry = {
                uuid: 'tx-1',
                type: 'SEND',
                status: 'COMPLETED',
                timestamp: '2025-01-01',
                amount: '10',
            }

            handleNewHistoryEntry(newEntry)

            const updatedData = queryClient.getQueryData<InfiniteData<HistoryResponse>>([
                TRANSACTIONS,
                'infinite',
                { limit: 20 },
            ])

            // Should successfully add to empty page
            expect(updatedData?.pages[0].entries).toHaveLength(1)
            expect(updatedData?.pages[0].entries[0].uuid).toBe('tx-1')
        })

        it('should detect duplicates even with different data fields', () => {
            const initialData: InfiniteData<HistoryResponse> = {
                pages: [
                    {
                        entries: [
                            { uuid: 'tx-1', type: 'SEND', status: 'COMPLETED', timestamp: '2025-01-01', amount: '10' },
                        ],
                        hasMore: false,
                    },
                ],
                pageParams: [undefined],
            }

            queryClient.setQueryData([TRANSACTIONS, 'infinite', { limit: 20 }], initialData)

            // Try to add entry with same UUID but different data
            const duplicateEntry: HistoryEntry = {
                uuid: 'tx-1', // Same UUID
                type: 'RECEIVE', // Different type
                status: 'PENDING', // Different status
                timestamp: '2025-01-03', // Different timestamp
                amount: '999', // Different amount
            }

            handleNewHistoryEntry(duplicateEntry)

            const updatedData = queryClient.getQueryData<InfiniteData<HistoryResponse>>([
                TRANSACTIONS,
                'infinite',
                { limit: 20 },
            ])

            // Should still reject because UUID matches
            expect(updatedData?.pages[0].entries).toHaveLength(1)
            expect(updatedData?.pages[0].entries[0]).toEqual({
                uuid: 'tx-1',
                type: 'SEND', // Original data preserved
                status: 'COMPLETED',
                timestamp: '2025-01-01',
                amount: '10',
            })
        })
    })
})
