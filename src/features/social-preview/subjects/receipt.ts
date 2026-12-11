import { getHistoryEntry } from '@/app/actions/history'
import {
    mapTransactionDataForDrawer,
    type TransactionDetails,
} from '@/components/TransactionDetails/transactionTransformer'
import { receiptHeadlineAmount } from '@/components/TransactionDetails/transaction-details.utils'
import { isStableCoin } from '@/utils/general.utils'
import type { HistoryEntry } from '@/utils/history.utils'
import type { Money, Person, PreviewSubject, SubjectOf } from '../types'

const UNREADABLE: PreviewSubject = { kind: 'unreadable' }
const TIMEOUT_MS = 3000
const ADDRESS = /^0x[0-9a-f]{40}$/i

type Receipt = SubjectOf<'receipt'>

// the intent kinds whose receipt names a payer and a payee; every other kind is no payment between two people
const VERBS: Record<string, Receipt['verb']> = {
    DIRECT_TRANSFER: 'send',
    P2P_SEND: 'send',
    P2P_REQUEST_FULFILL: 'request_payment',
    QR_PAY: 'qr_payment',
}

/**
 * The payment behind /receipt/<entryId>?kind=<kind>. Never throws: an unknown
 * entry, a failed or slow lookup gives an unreadable subject, so the crawler
 * gets the site default. The read never forwards the viewer's cookie, so the
 * owner's visit and a crawler's visit build the same card from the public
 * receipt (plan section 1.7). The payer (`senderAccount`) started it, so the
 * card speaks their language.
 */
export async function loadReceiptSubject({
    entryId,
    kind,
}: {
    entryId: string
    kind: string
}): Promise<PreviewSubject> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), TIMEOUT_MS)
    })
    try {
        const entry = await Promise.race([getHistoryEntry(entryId, kind, undefined), timeout])
        return entry ? receiptSubject(entry) : UNREADABLE
    } catch {
        return UNREADABLE
    } finally {
        clearTimeout(timer)
    }
}

function receiptSubject(entry: HistoryEntry): Receipt {
    const details = mapTransactionDataForDrawer(entry).transactionDetails
    const verb = (entry.extraData?.kind && VERBS[entry.extraData.kind]) || 'other'
    return {
        kind: 'receipt',
        verb,
        status: details.status === 'completed' ? 'done' : FAILED.has(details.status ?? '') ? 'failed' : 'pending',
        from: person(entry.senderAccount),
        to: verb === 'qr_payment' ? qrPayee(details) : person(entry.recipientAccount),
        amount: headlineAmount(details),
        date: new Date(details.date).toISOString(),
        // initiatorLocale arrives with peanut-api-ts#2550; until then the card is English
        initiatorLocale: typeof entry.initiatorLocale === 'string' ? entry.initiatorLocale : null,
    }
}

const FAILED: ReadonlySet<string> = new Set(['failed', 'cancelled', 'refunded', 'closed'])

function person(account?: { identifier: string; username?: string }): Person | undefined {
    if (!account) return undefined
    return { name: account.username, address: ADDRESS.test(account.identifier) ? account.identifier : undefined }
}

/**
 * A QR payment's payee as the receipt page names it: the merchant, or the
 * owner of a looked-up Pix key. Never the raw identifier, which for a Pix key
 * is the key itself (a tax id, phone or email). A name the app makes up from a
 * catalog key ("Merchant") is no name.
 */
function qrPayee(details: TransactionDetails): Person | undefined {
    return details.nameKey || !details.userName ? undefined : { name: details.userName }
}

/**
 * The amount the receipt page leads with (receiptHeadlineAmount): reais on a
 * Pix payout, dollars on everything else. A token that is no USD stablecoin has
 * no card amount, so the receipt gets the site default (plan 2.1).
 */
function headlineAmount(details: TransactionDetails): Money | undefined {
    const headline = receiptHeadlineAmount(details, Math.abs(Number(details.amount)), '')
    if (!(headline.amount > 0)) return undefined
    if (headline.currency === 'USD' && details.tokenSymbol && !isStableCoin(details.tokenSymbol)) return undefined
    return { amount: String(headline.amount), currency: headline.currency }
}
