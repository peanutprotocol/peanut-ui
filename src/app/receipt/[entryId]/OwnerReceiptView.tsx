'use client'

import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { TransactionDetailsReceipt } from '@/components/TransactionDetails/TransactionDetailsReceipt'
import {
    mapTransactionDataForDrawer,
    type TransactionDetails,
} from '@/components/TransactionDetails/transactionTransformer'
import type { IntentKind } from '@/components/TransactionDetails/strategies/registry'
import { TRANSACTIONS } from '@/constants/query.consts'
import { parseHistoryEntry } from '@/services/history-response'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { apiFetch } from '@/utils/api-fetch'
import { completeHistoryEntry, withOwnSendLinkOnly, type HistoryEntry } from '@/utils/history.utils'
import { useHydrationSnapshot } from '@/utils/native-platform'

const ownerHistoryEntryDecoder = customDecoder<HistoryEntry>('HistoryEntry', parseHistoryEntry)

/** Kinds whose receipt the server cannot finish for its owner (see OwnerReceiptView). */
const OWNER_READ_KINDS: ReadonlySet<IntentKind> = new Set<IntentKind>(['CRYPTO_DEPOSIT', 'SEND_LINK'])

/**
 * The receipt page, with one client-side read for the signed-in owner.
 *
 * SEND_LINK: only the sender's device holds the link's password, in
 * localStorage, so only a browser read can rebuild the link that Share and
 * Cancel need. The unclaimed-link reminder opens this page (TASK-26228). Until
 * that read lands, the receipt must not say that the link is on another device.
 * Without it the sender has no way to cancel, so a failed read is tried once more.
 *
 * CRYPTO_DEPOSIT:
 * The page renders on the server, and the server render is always anonymous:
 * `serverFetch` reads the session through `getAuthToken()`, which reads
 * js-cookie, which no-ops in a server component. The API is fine with that —
 * `/history/:entryId` is a capability URL and takes optional auth — but it
 * means the owner's OWN deposit receipt comes back in the public projection.
 * For a deposit that arrived on a standing bank account that is the wrong
 * document: the API aliases the retired crypto-link entry onto the canonical
 * virtual-account receipt for the owner and for nobody else, and the server
 * render never asks as the owner, so the owner never saw it.
 *
 * So the owner asks once more from the browser, where the token exists. The
 * cookie is deliberately NOT forwarded into `getHistoryEntry`: that function
 * is shared with the PDF route, which caches by entry, kind and locale under
 * a public `s-maxage`, and an owner-only body in that cache is a stranger's
 * bank details served to whoever asks next.
 *
 * Bounded on purpose — one request (SEND_LINK may retry it once, and reads
 * again on each visit, because anyone may claim the link in between), no
 * polling, and only where the answer can differ:
 *   - `OWNER_READ_KINDS` only.
 *   - Only after the authenticated user is known. Anonymous viewers and non-owner
 *     holders of an old link keep the public view, which is the whole point of
 *     a shared receipt.
 *   - A failure changes nothing: the server's projection stays on screen.
 */
export function OwnerReceiptView({
    entryId,
    kind,
    serverDetails,
}: {
    entryId: string
    kind: IntentKind
    /** what the anonymous server render produced; shown until an owner read lands */
    serverDetails: TransactionDetails
}) {
    const { userId, isFetchingUser, userFetchError } = useAuth()
    const ownerReadEnabled = !!userId && OWNER_READ_KINDS.has(kind)

    const { data } = useQuery({
        queryKey: [TRANSACTIONS, 'entry', entryId, kind, 'owner', userId],
        enabled: ownerReadEnabled,
        retry: kind === 'SEND_LINK' ? 1 : false,
        staleTime: kind === 'SEND_LINK' ? 0 : Infinity,
        refetchOnWindowFocus: false,
        queryFn: async (): Promise<TransactionDetails> => {
            const query = new URLSearchParams({ kind }).toString()
            const response = await apiFetch(`/history/${encodeURIComponent(entryId)}?${query}`)
            if (!response.ok) throw new Error(`Failed to fetch history entry: ${response.status}`)
            const decoded = await decodeApiResponse(response, ownerHistoryEntryDecoder, {
                route: '/history/:entryId',
                method: 'GET',
                fallbackMessage: `Failed to fetch history entry: ${response.status}`,
            })
            if (!decoded.ok) throw new Error(decoded.error)
            const entry = withOwnSendLinkOnly(await completeHistoryEntry(decoded.data), userId)
            return mapTransactionDataForDrawer(entry).transactionDetails
        },
    })

    // a cached link that was pending never hides that the server now has it as settled
    const isOutdatedLink = kind === 'SEND_LINK' && data?.status === 'pending' && serverDetails.status !== 'pending'
    const details = useHydrationSnapshot(
        () => (ownerReadEnabled && !isOutdatedLink ? (data ?? serverDetails) : serverDetails),
        () => serverDetails
    )

    // a failed session read is not an anonymous viewer: it may still be the sender
    const isLinkLookupPending = useHydrationSnapshot(
        () => kind === 'SEND_LINK' && !data && (ownerReadEnabled || isFetchingUser || !!userFetchError),
        () => kind === 'SEND_LINK'
    )

    return (
        <TransactionDetailsReceipt
            className="w-full"
            transaction={details}
            isPublic
            isLinkLookupPending={isLinkLookupPending}
        />
    )
}
