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
import { generateMetadata as generateBaseMetadata } from '@/app/metadata'
import { type Metadata } from 'next'
import { BASE_URL } from '@/constants/general.consts'
import { buildOgImageUrl } from '@/utils/og.utils'
import getOrigin from '@/lib/hosting/get-origin'
import { generateReceiptTitle, generateReceiptDescription, receiptOgImageParams } from './receipt-metadata.utils'
import { getReceiptAuthorization } from './receipt-auth'
import { PublicReceiptPage } from './PublicReceiptPage'

export async function generateMetadata({
    params,
    searchParams,
}: {
    params: Promise<{ entryId: string }>
    searchParams: Promise<Record<string, string | string[] | undefined>>
}): Promise<Metadata> {
    const basicMetadata = generateBaseMetadata({
        title: `Receipt`,
        description: `View the receipt for the transaction`,
    })

    const { entryId } = await params
    const resolvedParams = await searchParams
    const kind = resolveReceiptKind(resolvedParams.kind, resolvedParams.t)
    if (!entryId || !kind) {
        return basicMetadata
    }

    let transactionDetails: TransactionDetails
    try {
        // Crypto deposit links keep a public baseline across client account changes.
        const authorization = kind === 'CRYPTO_DEPOSIT' ? undefined : await getReceiptAuthorization()
        const entry = await getHistoryEntry(entryId, kind, authorization)
        if (!entry) {
            return basicMetadata
        }
        // Transform the entry data to get readable transaction details
        transactionDetails = mapTransactionDataForDrawer(entry).transactionDetails
    } catch {
        // the page body reports the failure; metadata just degrades
        return basicMetadata
    }

    // Generate dynamic title and description
    const title = generateReceiptTitle(transactionDetails)
    const description = generateReceiptDescription(transactionDetails.status || 'pending')

    // Generate dynamic OG image URL
    const origin = (await getOrigin()) || BASE_URL
    const ogImageUrl = buildOgImageUrl(receiptOgImageParams(transactionDetails), origin)

    const baseMetadata = generateBaseMetadata({
        title,
        description,
        keywords: 'crypto receipt, transaction receipt, payment receipt, Peanut Protocol',
    })
    // the receipt keeps its own legacy card until it moves to the social preview generator (TASK-24052, sp11)
    return {
        ...baseMetadata,
        openGraph: { ...baseMetadata.openGraph, images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }] },
        twitter: { ...baseMetadata.twitter, images: [ogImageUrl] },
    }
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
