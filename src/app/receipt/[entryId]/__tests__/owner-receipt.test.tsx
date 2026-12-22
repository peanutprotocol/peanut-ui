/**
 * The shared receipt page renders on the server, and the server render is
 * anonymous: `serverFetch` reads the session from js-cookie, which does not
 * exist in a server component. That is correct for the document everyone else
 * reads, and wrong for the one person who owns it — the API aliases a retired
 * crypto-link deposit onto the canonical virtual-account receipt for the owner
 * alone, so the owner was shown the public projection of their own deposit.
 *
 * These pin both halves: the page still asks the API anonymously (the answer
 * is shared with the PDF route's public cache), and the browser asks a second
 * time with the owner's token.
 */
import React from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'

let mockUserId: string | undefined
let mockIsFetchingUser = false
let mockUserFetchError: Error | null = null
jest.mock('@/context/authContext', () => ({
    useAuth: () => ({ userId: mockUserId, isFetchingUser: mockIsFetchingUser, userFetchError: mockUserFetchError }),
}))

jest.mock('@/app/actions/history', () => ({ getHistoryEntry: jest.fn() }))
jest.mock('@/utils/api-fetch', () => ({ apiFetch: jest.fn(), serverFetch: jest.fn() }))
jest.mock('@/utils/history.utils', () => ({
    ...jest.requireActual('@/utils/history.utils'),
    completeHistoryEntry: jest.fn(async (entry: unknown) => entry),
}))
jest.mock('@/components/TransactionDetails/transactionTransformer', () => ({
    mapTransactionDataForDrawer: jest.fn(),
}))
jest.mock('@/components/TransactionDetails/TransactionDetailsReceipt', () => ({
    TransactionDetailsReceipt: ({
        transaction,
        isLinkLookupPending,
    }: {
        transaction: TransactionDetails
        isLinkLookupPending?: boolean
    }) => (
        <div data-testid="receipt" data-link-lookup-pending={String(!!isLinkLookupPending)}>
            {transaction.id}
        </div>
    ),
}))
jest.mock('@/components/Global/NavHeader', () => ({ __esModule: true, default: () => null }))
jest.mock('@/components/0_Bruddle/PageContainer', () => ({
    __esModule: true,
    default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
jest.mock('next/server', () => ({ connection: jest.fn() }))
jest.mock('next/navigation', () => ({ notFound: jest.fn() }))
jest.mock('@sentry/nextjs', () => ({ captureException: jest.fn() }))

import { getHistoryEntry } from '@/app/actions/history'
import { apiFetch } from '@/utils/api-fetch'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { OwnerReceiptView } from '../OwnerReceiptView'
import ReceiptPage from '../page'

const mockGetHistoryEntry = getHistoryEntry as jest.MockedFunction<typeof getHistoryEntry>
const mockApiFetch = apiFetch as jest.MockedFunction<typeof apiFetch>
const mockMap = mapTransactionDataForDrawer as jest.MockedFunction<typeof mapTransactionDataForDrawer>

const ENTRY_ID = 'b27d2f1a-0000-4000-8000-000000000001'
/** the retired crypto-link entry every non-owner reads */
const PUBLIC_ENTRY = { uuid: ENTRY_ID, status: 'CANCELED' }
/** the canonical virtual-account receipt the API aliases to for the owner */
const OWNER_ENTRY = {
    uuid: 'va-onramp-1',
    type: 'TRANSACTION_INTENT',
    status: 'COMPLETED',
    amount: '100',
    userRole: 'RECIPIENT',
    timestamp: '2026-10-22T12:00:00.000Z',
    extraData: { kind: 'BRIDGE_ONRAMP' },
}

const details = (id: string) => ({ id }) as TransactionDetails

const renderClient = (ui: React.ReactElement) =>
    render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            {ui}
        </QueryClientProvider>
    )

beforeEach(() => {
    jest.clearAllMocks()
    mockUserId = undefined
    mockIsFetchingUser = false
    mockUserFetchError = null
    mockMap.mockImplementation(
        (entry: unknown) =>
            ({
                transactionDetails: details((entry as { uuid: string }).uuid),
            }) as ReturnType<typeof mapTransactionDataForDrawer>
    )
})

describe('the shared receipt page', () => {
    it('asks the API anonymously, so the PDF route keeps caching one public body', async () => {
        mockGetHistoryEntry.mockResolvedValue(PUBLIC_ENTRY as never)

        const ui = await ReceiptPage({
            params: Promise.resolve({ entryId: ENTRY_ID }),
            searchParams: Promise.resolve({ kind: 'CRYPTO_DEPOSIT' }),
        })
        renderClient(ui as React.ReactElement)

        // the shared read takes the id and the kind and nothing else — no
        // cookie, no bearer token, nothing that could vary the cached body
        expect(mockGetHistoryEntry).toHaveBeenCalledWith(ENTRY_ID, 'CRYPTO_DEPOSIT', undefined)
        expect(await screen.findByTestId('receipt')).toHaveTextContent(ENTRY_ID)
    })
})

describe('the owner read from the browser', () => {
    const ownerResponse = () =>
        ({ ok: true, status: 200, json: jest.fn().mockResolvedValue(OWNER_ENTRY) }) as unknown as Response

    it('an owner sees the virtual-account receipt the API aliases to', async () => {
        mockUserId = 'owner-a'
        mockApiFetch.mockResolvedValue(ownerResponse())

        renderClient(<OwnerReceiptView entryId={ENTRY_ID} kind="CRYPTO_DEPOSIT" serverDetails={details(ENTRY_ID)} />)

        await waitFor(() => expect(screen.getByTestId('receipt')).toHaveTextContent('va-onramp-1'))
        expect(mockApiFetch).toHaveBeenCalledTimes(1)
        expect(mockApiFetch).toHaveBeenCalledWith(`/history/${ENTRY_ID}?kind=CRYPTO_DEPOSIT`)
        // never the shared server action: its answer feeds a public cache
        expect(mockGetHistoryEntry).not.toHaveBeenCalled()
    })

    it('an anonymous holder of the old link keeps the public view', async () => {
        renderClient(<OwnerReceiptView entryId={ENTRY_ID} kind="CRYPTO_DEPOSIT" serverDetails={details(ENTRY_ID)} />)

        await waitFor(() => expect(screen.getByTestId('receipt')).toHaveTextContent(ENTRY_ID))
        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it('spends no request on a kind the owner alias cannot apply to', async () => {
        mockUserId = 'owner-a'

        renderClient(<OwnerReceiptView entryId={ENTRY_ID} kind="OFFRAMP" serverDetails={details(ENTRY_ID)} />)

        await waitFor(() => expect(screen.getByTestId('receipt')).toHaveTextContent(ENTRY_ID))
        expect(mockApiFetch).not.toHaveBeenCalled()
    })

    it('leaves the server projection on screen when the owner read fails', async () => {
        mockUserId = 'owner-a'
        mockApiFetch.mockResolvedValue({ ok: false, status: 503 } as unknown as Response)

        renderClient(<OwnerReceiptView entryId={ENTRY_ID} kind="CRYPTO_DEPOSIT" serverDetails={details(ENTRY_ID)} />)

        await waitFor(() => expect(mockApiFetch).toHaveBeenCalled())
        expect(screen.getByTestId('receipt')).toHaveTextContent(ENTRY_ID)
    })
})

// Only the sender's browser holds a link's password, so the server cannot build
// the link that Share and Cancel need (TASK-26228).
describe('a sent link opened from the unclaimed-link reminder', () => {
    const LINK_ENTRY = { ...OWNER_ENTRY, uuid: 'sent-link-owner', extraData: { kind: 'SEND_LINK' } }
    const view = () => <OwnerReceiptView entryId={ENTRY_ID} kind="SEND_LINK" serverDetails={details(ENTRY_ID)} />
    const lookupPending = () => screen.getByTestId('receipt').dataset.linkLookupPending

    it('the browser reads the link, and the lookup is pending until it does', async () => {
        mockUserId = 'sender'
        mockApiFetch.mockResolvedValue({ ok: true, status: 200, json: async () => LINK_ENTRY } as Response)

        renderClient(view())
        expect(lookupPending()).toBe('true')

        await waitFor(() => expect(screen.getByTestId('receipt')).toHaveTextContent('sent-link-owner'))
        expect(lookupPending()).toBe('false')
        expect(mockApiFetch).toHaveBeenCalledWith(`/history/${ENTRY_ID}?kind=SEND_LINK`)
    })

    it('a failed read never settles the lookup, so the receipt does not blame another device', async () => {
        mockUserId = 'sender'
        mockApiFetch.mockResolvedValue({ ok: false, status: 503 } as unknown as Response)

        jest.useFakeTimers()
        try {
            renderClient(view())
            // past the one retry, so the read has really failed
            await act(async () => void (await jest.advanceTimersByTimeAsync(10_000)))
        } finally {
            jest.useRealTimers()
        }

        expect(mockApiFetch).toHaveBeenCalledTimes(2)
        expect(screen.getByTestId('receipt')).toHaveTextContent(ENTRY_ID)
        expect(lookupPending()).toBe('true')
    })

    it('a session that failed to load is not an anonymous viewer', () => {
        mockUserFetchError = new Error('backend down')
        renderClient(view())
        expect(lookupPending()).toBe('true')
    })

    it('waits for the session, then settles without a read for an anonymous viewer', () => {
        mockIsFetchingUser = true
        const { unmount } = renderClient(view())
        expect(lookupPending()).toBe('true')
        unmount()

        mockIsFetchingUser = false
        renderClient(view())
        expect(lookupPending()).toBe('false')
        expect(mockApiFetch).not.toHaveBeenCalled()
    })
})

describe('owner-receipt cache isolation', () => {
    const publicResponse = () => ({ ok: true, json: async () => PUBLIC_ENTRY }) as Response
    const ownerResponse = () => ({ ok: true, json: async () => OWNER_ENTRY }) as Response
    const receiptTree = (client: QueryClient) => (
        <QueryClientProvider client={client}>
            <OwnerReceiptView entryId={ENTRY_ID} kind="CRYPTO_DEPOSIT" serverDetails={details(ENTRY_ID)} />
        </QueryClientProvider>
    )

    it('keeps the private projection separate across logins sharing one QueryClient', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        mockUserId = 'owner-a'
        mockApiFetch.mockResolvedValueOnce(ownerResponse()).mockResolvedValue(publicResponse())
        const { rerender } = render(receiptTree(client))
        await waitFor(() => expect(screen.getByTestId('receipt')).toHaveTextContent('va-onramp-1'))

        mockUserId = undefined
        rerender(receiptTree(client))
        expect(screen.getByTestId('receipt')).toHaveTextContent(ENTRY_ID)
        expect(mockApiFetch).toHaveBeenCalledTimes(1)

        mockUserId = 'viewer-b'
        rerender(receiptTree(client))
        expect(screen.getByTestId('receipt')).toHaveTextContent(ENTRY_ID)
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(2))
        expect(screen.getByTestId('receipt')).not.toHaveTextContent('va-onramp-1')
    })

    it('does not expose a late owner response to the next login', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
        let finishOwner!: (response: Response) => void
        mockUserId = 'owner-a'
        mockApiFetch.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finishOwner = resolve
                })
        )
        mockApiFetch.mockResolvedValue(publicResponse())
        const { rerender } = render(receiptTree(client))
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(1))

        mockUserId = 'viewer-b'
        rerender(receiptTree(client))
        await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(2))
        await act(async () => {
            finishOwner(ownerResponse())
        })
        expect(screen.getByTestId('receipt')).toHaveTextContent(ENTRY_ID)
        expect(screen.getByTestId('receipt')).not.toHaveTextContent('va-onramp-1')
    })
})
