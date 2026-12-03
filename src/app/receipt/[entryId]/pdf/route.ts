import { createHash } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { captureException } from '@sentry/nextjs'
import { createTranslator } from 'next-intl'
import { getHistoryEntry } from '@/app/actions/history'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { hasPublicReceipt } from '@/components/TransactionDetails/transaction-predicates'
import { resolveReceiptKind } from '@/components/TransactionDetails/strategies/registry'
import { isFinalState, type HistoryEntry } from '@/utils/history.utils'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import { isOwnBridgeAccountFlow } from '@/utils/provider.utils'
import { normalizeUserProfile, type UserProfileWire } from '@/utils/residence-profile'

const nullableUserProfileDecoder = customDecoder<{ profile: UserProfileWire | null }>(
    'ReceiptOwnerUserProfile',
    (body) => {
        if (body === null) return { profile: null }
        return isRecord(body) ? { profile: body as unknown as UserProfileWire } : null
    }
)
import { APP_LOCALES, resolveLocale } from '@/i18n/app/config'
import { loadMessages } from '@/i18n/app/messages'
import { buildReceiptPdfModel, type PdfTranslate, type ReceiptPdfOwner } from './receipt-pdf-model'
import { renderReceiptPdf } from './ReceiptPdfDocument'

export const runtime = 'nodejs'

// A full react-pdf render (font shaping, layout, deflate) on a PUBLIC route is
// expensive, and a CDN keys on the whole query string — so `?…&_=1`, `&_=2`, …
// each miss the shared cache and would force a fresh render every time. Collapse
// that: identical receipts render once per short window per instance, so
// cache-busted or uncacheable (cookie-locale, non-final) requests cost a map
// lookup instead of a render. Bounded so a wide spread of ids cannot grow it.
const RENDER_CACHE_MAX = 32
const FINAL_TTL_MS = 60_000
const PENDING_TTL_MS = 10_000
const renderCache = new Map<string, { bytes: Buffer; expiresAt: number }>()
// A cold key is the dangerous case: without this, N simultaneous requests all
// read the empty map and each run a full render before any of them writes. One
// render per key is in flight at a time; everyone else awaits it.
const inFlight = new Map<string, Promise<Buffer>>()

function readRenderCache(key: string): Buffer | undefined {
    const hit = renderCache.get(key)
    if (!hit) return undefined
    if (hit.expiresAt <= Date.now()) {
        renderCache.delete(key)
        return undefined
    }
    // refresh recency for the bounded eviction below
    renderCache.delete(key)
    renderCache.set(key, hit)
    return hit.bytes
}

function writeRenderCache(key: string, bytes: Buffer, ttlMs: number): void {
    renderCache.set(key, { bytes, expiresAt: Date.now() + ttlMs })
    while (renderCache.size > RENDER_CACHE_MAX) {
        const oldest = renderCache.keys().next().value
        if (oldest === undefined) break
        renderCache.delete(oldest)
    }
}

/**
 * The requester's profile, read once, when they own the entry and the document
 * needs it: the owner's residence picks the Bridge entity on their own
 * on/off-ramp, and the owner's Show full name setting names the sender of an
 * Avenia Pix payout. Every party on the entry carries the owner's userId, and
 * the requester's /users/me must match. A send-link claim or guest send can
 * name another user, so it keeps the brand-only record. A requester who is not
 * the owner answers null. A failed read keeps the brand-only record and names
 * the sender by username alone, never by a name the setting may hide.
 */
async function readReceiptOwner(
    entry: HistoryEntry,
    authorization: string | undefined
): Promise<ReceiptPdfOwner | null> {
    const needsResidence = entry.extraData?.provider === 'BRIDGE' && isOwnBridgeAccountFlow(entry.extraData?.bridgeFlow)
    if (!authorization || (!needsResidence && !entry.extraData?.pixPayout)) return null
    const partyIds = [entry.senderAccount?.userId, entry.recipientAccount?.userId].filter(Boolean)
    if (partyIds.length === 0) return null
    const unread: ReceiptPdfOwner = { residence: null, person: { username: entry.senderAccount?.username } }
    try {
        const response = await serverFetch('/users/me', {
            headers: { Authorization: authorization, 'x-residence-format': 'compact' },
        })
        if (!response.ok) return unread
        const decoded = await decodeApiResponse(response, nullableUserProfileDecoder, {
            route: '/users/me',
            method: 'GET',
            fallbackMessage: 'Could not read user profile',
        })
        if (!decoded.ok) return unread
        const me = decoded.data.profile ? normalizeUserProfile(decoded.data.profile) : null
        const requesterId = me?.user?.userId
        if (!me || !requesterId || !partyIds.every((id) => id === requesterId)) return null
        return { residence: me.residence?.verified?.country ?? null, person: me.user }
    } catch (error) {
        captureException(error)
        return unread
    }
}

const notFound = () => new NextResponse('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } })

/**
 * GET /receipt/[entryId]/pdf — a downloadable, branded receipt document.
 * An entry the API marks as a public receipt is a capability URL; every other
 * entry requires owner/participant authentication enforced by the API.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ entryId: string }> }) {
    const { entryId } = await params
    const searchParams = request.nextUrl.searchParams
    const kind = resolveReceiptKind(searchParams.get('kind') ?? undefined, searchParams.get('t') ?? undefined)
    if (!entryId || !kind) {
        return notFound()
    }

    // Web can authenticate with its same-origin cookie; native explicitly
    // forwards the stored bearer through CapacitorHttp. The API remains the
    // authority for participant access to non-public receipts.
    const bearerHeader = request.headers.get('authorization')
    const cookieToken = request.cookies.get('jwt-token')?.value
    const authorization = bearerHeader ?? (cookieToken ? `Bearer ${cookieToken}` : undefined)

    let entry
    try {
        entry = await getHistoryEntry(entryId, kind, authorization)
    } catch (error) {
        captureException(error)
        return new NextResponse('Failed to load receipt', { status: 502, headers: { 'Cache-Control': 'no-store' } })
    }
    if (!entry) {
        return notFound()
    }

    try {
        const { transactionDetails } = mapTransactionDataForDrawer(entry)
        // An anonymous request renders only an entry the API marked as a
        // public receipt. A bearer/cookie request may render a private entry
        // only after the API's participant check returned it above.
        const isPublicReceipt = hasPublicReceipt(transactionDetails)
        if (!isPublicReceipt && !authorization) {
            return notFound()
        }
        // The PDF bytes vary by locale, so the locale must be part of the
        // cache key — i.e. part of the URL. The affordance always passes
        // ?locale=<AppLocale>; an unknown/missing param falls back to the
        // app-locale cookie, and those responses stay uncacheable (no Vary
        // dance) — a cookie-derived body must never be CDN-shared.
        const localeParam = searchParams.get('locale')
        const paramLocale = APP_LOCALES.find((l) => l === localeParam)
        const locale = paramLocale ?? resolveLocale(request.cookies.get('app-locale')?.value)
        const [messages, owner] = await Promise.all([loadMessages(locale), readReceiptOwner(entry, authorization)])
        const t = createTranslator({ locale, messages }) as PdfTranslate
        // the owner's profile only ever reaches an authorized render, and
        // those skip the process cache and answer no-store below
        const model = buildReceiptPdfModel(transactionDetails, t, locale, owner)
        const isFinal = isFinalState(entry)
        // the model is everything the bytes are rendered from, so its hash
        // keeps a render (cached or in flight) from answering for a later
        // state of the same receipt — pending → completed, a refund, an
        // amount fix — and pending bytes never land under a final-state key
        const modelHash = createHash('sha256').update(JSON.stringify(model)).digest('base64url')
        const cacheKey = `${entryId}|${kind}|${locale}|${modelHash}`
        // Authenticated renders may contain participant-only fields and can
        // differ by viewer. Keep them out of the shared process/CDN cache.
        let pdf = authorization ? undefined : readRenderCache(cacheKey)
        if (!pdf && !authorization) {
            let pending = inFlight.get(cacheKey)
            if (!pending) {
                pending = renderReceiptPdf(model)
                inFlight.set(cacheKey, pending)
                // drop the slot on rejection too, or one failure poisons the key
                pending.finally(() => inFlight.delete(cacheKey)).catch(() => {})
            }
            pdf = await pending
            writeRenderCache(cacheKey, pdf, isFinal ? FINAL_TTL_MS : PENDING_TTL_MS)
        }
        if (!pdf) pdf = await renderReceiptPdf(model)

        return new NextResponse(new Uint8Array(pdf), {
            headers: {
                'Content-Type': 'application/pdf',
                // inline + filename: renders in the browser/native sheet, and
                // saves under a sensible name (the page's anchor adds
                // `download` to force the save on web).
                'Content-Disposition': `inline; filename="${model.fileName}"`,
                'Cache-Control': !authorization && paramLocale && isFinal ? 'public, s-maxage=3600' : 'no-store',
            },
        })
    } catch (error) {
        captureException(error)
        return new NextResponse('Failed to render receipt', { status: 500, headers: { 'Cache-Control': 'no-store' } })
    }
}
