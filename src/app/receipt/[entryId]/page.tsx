import { connection } from 'next/server'
import { notFound } from 'next/navigation'
import { captureException } from '@sentry/nextjs'
import { isFinalState, type HistoryEntry } from '@/utils/history.utils'
import { getHistoryEntry } from '@/app/actions/history'
import {
    mapTransactionDataForDrawer,
    type TransactionDetails,
} from '@/components/TransactionDetails/transactionTransformer'
import { resolveReceiptKind } from '@/components/TransactionDetails/strategies/registry'
import { OwnerReceiptView } from './OwnerReceiptView'
import { type Metadata } from 'next'
import { socialPreview } from '@/features/social-preview/social-preview'
import { loadReceiptSubject } from '@/features/social-preview/subjects/receipt'
import { getReceiptAuthorization } from './receipt-auth'
import { PublicReceiptPage } from './PublicReceiptPage'

// the payment's card (T2 once it is done), in the payer's language; never the viewer's cookie
export async function generateMetadata({
    params,
    searchParams,
}: {
    params: Promise<{ entryId: string }>
    searchParams: Promise<Record<string, string | string[] | undefined>>
}): Promise<Metadata> {
    const { entryId } = await params
    const resolvedParams = await searchParams
    const kind = resolveReceiptKind(resolvedParams.kind, resolvedParams.t)
    if (!entryId || !kind) return socialPreview({ kind: 'unreadable' })
    return socialPreview(await loadReceiptSubject({ entryId, kind }))
}

export default async function ReceiptPage({
    params,
    searchParams,
}: {
    params: Promise<{ entryId: string }>
    searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
    const { entryId } = await params
    const resolvedParams = await searchParams
    const kind = resolveReceiptKind(resolvedParams.kind, resolvedParams.t)
    // No resolvable kind — most often a pre-May-2026 `?t=` link whose id no
    // longer resolves. A hard 404 reads as breakage on a link users hold, so
    // show a branded explanation instead.
    if (!entryId || !kind) {
        return <PublicReceiptPage state="gone" />
    }
    let entry: HistoryEntry | null
    try {
        // Crypto deposit links keep a public baseline across client account changes.
        const authorization = kind === 'CRYPTO_DEPOSIT' ? undefined : await getReceiptAuthorization()
        entry = await getHistoryEntry(entryId, kind, authorization)
    } catch (error) {
        // A BE hiccup was crashing the whole Server Components render
        // (PEANUT-UI-4S9); keep the Sentry signal but render a retryable state.
        captureException(error)
        return <PublicReceiptPage state="loadFailed" />
    }
    if (!entry) {
        notFound()
    }
    if (!isFinalState(entry)) {
        await connection()
    }
    let transactionDetails: TransactionDetails | undefined
    try {
        transactionDetails = mapTransactionDataForDrawer(entry).transactionDetails
    } catch (error) {
        captureException(error)
    }
    if (!transactionDetails) {
        return <PublicReceiptPage state="loadFailed" />
    }
    return (
        <PublicReceiptPage>
            <OwnerReceiptView entryId={entryId} kind={kind} serverDetails={transactionDetails} />
        </PublicReceiptPage>
    )
}
