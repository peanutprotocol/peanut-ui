import { formatIban } from '@/utils/general.utils'
import { formatBankAmount } from '@/utils/currency'
import { isCryptoAddressType, maskAccountIdentifier } from '@/utils/account-mask.utils'
import { receiptPixKey } from '@/utils/pix-key-format.utils'
import { type TransactionDetails } from './transactionTransformer'
import { isPixPayout } from './transaction-predicates'

// union type for all possible rows in the receipt
export type TransactionDetailsRowKey =
    | 'createdAt'
    | 'statusDate'
    | 'from'
    | 'to'
    | 'tokenAndNetwork'
    | 'txId'
    | 'conversion'
    | 'exchangeRate'
    | 'bankAccountDetails'
    | 'bank'
    | 'pixTransactionId'
    | 'senderReference'
    | 'paymentReference'
    | 'depositInstructions'
    | 'networkFee'
    | 'recipientReceives'
    | 'fee'
    | 'bankReceives'
    | 'provider'
    | 'peanutFee'
    | 'points'
    | 'comment'
    | 'attachment'
    | 'mantecaDepositInfo'
    | 'cardPayment'

// order of the rows in the receipt (must match actual rendering order in
// component): who, money (provider last), trace, other, deposit instructions
export const transactionDetailsRowKeys: TransactionDetailsRowKey[] = [
    'from',
    'to',
    'mantecaDepositInfo',
    'bankAccountDetails',
    'bank',
    'tokenAndNetwork',
    'conversion',
    'exchangeRate',
    'networkFee',
    'recipientReceives',
    'fee',
    'peanutFee',
    'bankReceives',
    'provider',
    'createdAt',
    'statusDate',
    'txId',
    'cardPayment',
    'paymentReference',
    'pixTransactionId',
    'senderReference',
    'points',
    'comment',
    'attachment',
    'depositInstructions',
]

/**
 * The amount a receipt leads with, its currency, and the sign in front of it.
 *
 * A request pot states what it COLLECTED. Its `amount` is the goal it asked
 * for, which is not proof that any money arrived, and a pot never carries a
 * direction sign. A Pix payout states the reais the payee received, as a
 * Brazilian bank's receipt does; the Converted row keeps the dollars that left
 * the wallet (TASK-25651). Everything else states its own amount in dollars,
 * signed the way the history list signs it.
 *
 * The receipt screen, the PDF and the share preview all derive from here. They
 * used to disagree: a $100 pot that collected $40 printed $100.00 on screen and
 * $40.00 in the PDF, and the PDF dropped the sign so a refund and a spend of
 * the same value printed the same headline.
 */
/**
 * A Pix deposit that has no USD quote or settlement yet (e.g. a reusable static Pix deposit while
 * inbound/converting or returned before conversion): its only known amount is the reais paid, so
 * Activity, the receipt screen, the PDF and share previews lead with BRL instead of "$0".
 */
export const isUnquotedPixDeposit = (transaction: {
    direction?: TransactionDetails['direction']
    amount?: number | bigint
    currency?: TransactionDetails['currency']
    extraDataForDrawer?: TransactionDetails['extraDataForDrawer']
}): boolean => {
    const isPixDeposit =
        transaction.extraDataForDrawer?.isPix === true &&
        (transaction.direction === 'bank_deposit' || transaction.extraDataForDrawer?.kind === 'ONRAMP')
    if (!isPixDeposit) return false
    const usd = Number(transaction.amount ?? 0)
    const brl = transaction.currency?.code?.toUpperCase() === 'BRL' ? Number(transaction.currency.amount) : Number.NaN
    return !(usd > 0) && brl > 0
}

export const receiptHeadlineAmount = (
    transaction: {
        direction?: TransactionDetails['direction']
        isRequestPotLink?: boolean
        totalAmountCollected?: number | string | null
        currency?: TransactionDetails['currency']
        extraDataForDrawer?: TransactionDetails['extraDataForDrawer']
    },
    /** the dollar amount the caller derived for any other receipt */
    fallbackAmount: number,
    sign: '-' | '+' | ''
): { amount: number; currency: string; sign: '-' | '+' | ''; isCollectedTotal: boolean } => {
    if (transaction.isRequestPotLink) {
        const collected = Number(transaction.totalAmountCollected)
        return {
            amount: Number.isFinite(collected) ? collected : 0,
            currency: 'USD',
            sign: '',
            isCollectedTotal: true,
        }
    }
    const reais =
        (isPixPayout(transaction) || isUnquotedPixDeposit({ ...transaction, amount: fallbackAmount })) &&
        transaction.currency?.code?.toUpperCase() === 'BRL'
            ? Number(transaction.currency.amount)
            : Number.NaN
    if (reais > 0) return { amount: reais, currency: 'BRL', sign, isCollectedTotal: false }
    return {
        amount: Number.isFinite(fallbackAmount) ? fallbackAmount : 0,
        currency: 'USD',
        sign,
        isCollectedTotal: false,
    }
}

/**
 * A request asked in another currency, as the requester asked it ("€88").
 *
 * A request is priced once in dollars, and every amount on its row and receipt
 * is that dollar figure. Without this the requester never saw the currency they
 * asked in. Undefined for a dollar request and for an API that does not send it.
 */
export const requestedInCurrency = (transaction: {
    isRequestPotLink?: boolean
    extraDataForDrawer?: { requestedAmount?: string; requestCurrency?: string }
}): string | undefined => {
    const currency = transaction.extraDataForDrawer?.requestCurrency?.toUpperCase()
    const amount = Number(transaction.extraDataForDrawer?.requestedAmount)
    if (!transaction.isRequestPotLink || !currency || currency === 'USD' || !(amount > 0)) return undefined
    return formatBankAmount(amount, currency)
}

/** Which lifecycle event a receipt's status-dated row names. */
export type ReceiptStatusDateKind = 'created' | 'completed' | 'claimed' | 'cancelled' | 'refunded' | 'closed'

/**
 * The receipt's status date: the moment the documented state was established,
 * never the download time. Cancelled and closed receipts date from the
 * cancellation, refunded from the refund, completed from the claim or
 * settlement, pending from creation.
 *
 * One rule for the details card's status row and the PDF's "Date" line, so
 * the two can never disagree. It replaced a separate "Issued on" row that
 * printed the same value as the Completed / Cancelled row above it.
 */
export const receiptStatusDate = (transaction: {
    status?: string
    cancelledDate?: string | Date
    completedAt?: string | Date
    claimedAt?: string | Date
    createdAt?: string | Date
    date: string | Date
}): { kind: ReceiptStatusDateKind; date: Date } | undefined => {
    const { status } = transaction
    let kind: ReceiptStatusDateKind
    let source: string | Date | undefined
    if (status === 'cancelled') {
        kind = 'cancelled'
        source = transaction.cancelledDate || transaction.createdAt || transaction.date
    } else if (status === 'closed') {
        kind = 'closed'
        source = transaction.cancelledDate || transaction.date || transaction.createdAt
    } else if (status === 'refunded') {
        kind = 'refunded'
        source = transaction.date || transaction.completedAt || transaction.createdAt
    } else if (status === 'completed') {
        // A claim completes a link, so a claimed receipt names the claim once
        // instead of printing both a Claimed and a Completed row.
        kind = transaction.claimedAt ? 'claimed' : 'completed'
        source = transaction.claimedAt || transaction.completedAt || transaction.date || transaction.createdAt
    } else {
        kind = 'created'
        source = transaction.createdAt || transaction.date
    }
    if (!source) return undefined
    const date = new Date(source)
    return isNaN(date.getTime()) ? undefined : { kind, date }
}

/** Whether two receipt timestamps print as the same value. Receipt dates show
 *  minutes, so two events inside one minute read as one repeated row. */
export const isSameReceiptMinute = (a: Date, b: Date): boolean =>
    Math.floor(a.getTime() / 60_000) === Math.floor(b.getTime() / 60_000)

// SEPA structured-remittance fields arrive as "/ROC/<originator reference>//<remittance>":
// banks fill an empty originator reference with "NOT PROVIDED", and the text the
// payer typed (Santander, 26 Sep: "/ROC/NOT PROVIDED//testtttt") follows the "//".
const SENDER_NOTE_TAG = /^\/ROC\//i
const SENDER_NOTE_PLACEHOLDER = /^NOT\s*PROVIDED$/i

/**
 * The payer's note on a bank deposit, or undefined when there is nothing a
 * person wrote. A placeholder such as "/ROC/NOT PROVIDED" is not a note: the
 * row printed it as if the payer had typed it. Third-party text — render it
 * as plain text only.
 */
export const senderNoteText = (raw: string | null | undefined): string | undefined => {
    const text = (raw ?? '').trim()
    // Only the first "//" is the delimiter; the payer's own text may contain more (a URL).
    const body = text.replace(SENDER_NOTE_TAG, '')
    const cut = body.indexOf('//')
    const parts = SENDER_NOTE_TAG.test(text) && cut >= 0 ? [body.slice(0, cut), body.slice(cut + 2)] : [body]
    const written = parts.map((part) => part.trim()).filter((part) => part && !SENDER_NOTE_PLACEHOLDER.test(part))
    return written.length > 0 ? written.join(' · ') : undefined
}

/** Which label a bank-account row carries. Callers map it to display text —
 *  this module stays copy-free. */
export type BankAccountLabelKey = 'iban' | 'clabe' | 'accountNumber' | 'address' | 'pixKey' | 'account'

/** A payout account that is a Pix key (wire `pix`, `BANK_PIX`): the key it paid. */
export const isPixAccountType = (type: string): boolean => type.toLowerCase().endsWith('pix')

/**
 * BE sends Prisma `AccountType` enum values like `BANK_IBAN` / `BANK_CLABE`
 * (not raw `'iban'`). Match by suffix so `BANK_IBAN` → `'iban'` without a
 * separate normalisation layer at every call site.
 */
export const bankAccountLabelKey = (type: string): BankAccountLabelKey => {
    const t = type.toLowerCase()
    if (isCryptoAddressType(type)) return 'address'
    if (t.endsWith('iban')) return 'iban'
    if (t.endsWith('clabe')) return 'clabe'
    if (isPixAccountType(type)) return 'pixKey'
    // Argentina (Manteca): a CBU, a CVU or an alias such as a Mercado Pago one,
    // and the type does not say which (TASK-23266)
    if (t.endsWith('cbu') || t.endsWith('cvu')) return 'account'
    return 'accountNumber'
}

/**
 * The value of the receipt's account row, one rule for the details card and the PDF: a Pix key whole,
 * as `receiptPixKey` prints it, any other account masked by its rail. A saved-account list row keeps
 * its own shorter form (`maskAccountIdentifier`).
 */
export const receiptAccountIdentifier = (identifier: string, type: string): string =>
    isPixAccountType(type) ? receiptPixKey(identifier) : maskAccountIdentifier(identifier, type)

/**
 * Copy target for the receipt's account-details row. Bank rails copy the
 * IBAN-formatted (uppercased, space-chunked) form; crypto destinations
 * (CRYPTO_WITHDRAW to Tron/Solana/EVM — wire `type` `'address'` /
 * `'evm-address'` / `'peanut-wallet'`) copy the address VERBATIM.
 * `formatIban` treats any string starting with two letters as an IBAN, and
 * every Tron address starts with 'T…', so it was uppercasing + chunking
 * case-sensitive base58 into an unusable address.
 */
export const getAccountCopyValue = (identifier: string, type: string) =>
    // a Pix key is copied as the directory holds it: an email key read as an IBAN would come out upper case
    isCryptoAddressType(type) || isPixAccountType(type) ? identifier : formatIban(identifier)

/**
 * Recover a 2-letter ISO country code from a Rain merchant-country value.
 * Rain populates the field as ISO-2 in nominal data, but legacy intents and
 * edge merchants sometimes ship it joined with the city ("San Francisco, US")
 * or in whitespace-padded form. Returns the lowercased 2-letter tail when one
 * is recoverable, null otherwise. Shared by CardPaymentRows (location flag)
 * and LocalRailNudge (country → local-rail nudge).
 */
export function extractMerchantIso2(value: string | null | undefined): string | null {
    if (!value) return null
    const trimmed = value.trim()
    if (trimmed.length === 0) return null
    const tail = trimmed.split(/[\s,]+/).pop() ?? ''
    return /^[a-z]{2}$/i.test(tail) ? tail.toLowerCase() : null
}

/** Rain often returns merchant names ALL-CAPS when its enrichment pipeline
 *  doesn't recognize the brand ("BOYACA", "ANTHROPIC"). When that happens,
 *  display them in Title Case for readability — but only when the name is
 *  long enough that title-casing won't garble a real acronym (KFC, IBM,
 *  BBC stay as-is). Mixed-case names are returned unchanged so enriched
 *  brand names like "iPhone Store" or "Acme Coffee" aren't mangled. Shared
 *  by every card/QR strategy that surfaces a merchant name. */
const ACRONYM_LENGTH_THRESHOLD = 4
export function normalizeMerchantName(raw: string): string {
    if (raw !== raw.toUpperCase()) return raw
    if (raw.length <= ACRONYM_LENGTH_THRESHOLD) return raw
    return raw.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Parse a wire amount defensively. BE amounts are plain decimal strings
 *  ("14.68"), but strip currency formatting before parsing — `Number('-1,468')`
 *  is NaN. Single source of the parse rule for the TransactionDetails module
 *  (list-row refund detection AND the transformer's usdAmount), so the two
 *  can never read the same wire amount differently. */
export function parseWireAmount(amount: string | number | null | undefined): number {
    if (amount === null || amount === undefined) return NaN
    return parseFloat(String(amount).replace(/[^\d.-]/g, ''))
}

/** Refund detection off the wire amount — NaN never routes to refund. Used
 *  by the cardSpend strategy's negative-auth detection. */
export function isNegativeWireAmount(amount: string | number | null | undefined): boolean {
    const n = parseWireAmount(amount)
    return Number.isFinite(n) && n < 0
}

/** Parse a cents amount and reject NaN / Infinity / null up-front so the
 *  drawer never renders "Charged in NaN EUR". Shared by CardPaymentRows
 *  (breakdown math) and CardAdjustmentNotice (over-capture gate) so both
 *  read Rain's auth/settled cents identically. */
export function parseCents(value: string | null | undefined): number | null {
    if (value == null) return null
    const n = Number(value)
    return Number.isFinite(n) ? n : null
}
