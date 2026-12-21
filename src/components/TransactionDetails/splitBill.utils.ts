import { normalizeMerchantName } from './transaction-details.utils'

/**
 * The "Split this bill" deep link (shown on QR payments and card spends) and
 * the share math the request screen runs on it (TASK-25900).
 *
 * The requester already paid the whole bill, so the request asks the others
 * for their shares only: with N people, one share is the bill / N rounded down
 * to the cent, and the request is (N - 1) shares. The requester absorbs any
 * leftover cent. One request covers every friend; a request link already
 * takes several payers.
 */

/** The payer and one friend: the count "Split this bill" opens with. */
export const DEFAULT_SPLIT_PEOPLE = 2
/** The largest count the request screen offers; a bigger group types the amount. */
export const MAX_SPLIT_PEOPLE = 10

/** What a receipt calls a payment whose merchant is unknown: a placeholder, not a name. */
const UNNAMED_MERCHANTS = ['Card payment', 'Merchant']

/**
 * Whether a merchant name is really a payment key. A bare Pix key payment
 * names its merchant by the key itself, cut to 25 characters (pixKeyToBRCode),
 * so a cut email or random key is told by its length without a space. Errs on
 * the side of dropping a real name: that only leaves the comment empty.
 */
function looksLikePaymentKey(name: string): boolean {
    // an email, whole or cut after the @
    if (/\S@/.test(name)) return true
    // a random key (UUID), or any key cut at 25 characters
    if (/^\S{25,}$/.test(name)) return true
    // a CPF, CNPJ or phone, bare, punctuated or masked
    return /^[\d\s+().*/-]+$/.test(name) && name.replace(/\D/g, '').length >= 6
}

/** The merchant as the link may carry it, or null when there is no name or it is a payment key. */
function shareableMerchant(merchantName?: string | null): string | null {
    const name = merchantName?.trim()
    if (!name || UNNAMED_MERCHANTS.includes(name) || looksLikePaymentKey(name)) return null
    return normalizeMerchantName(name)
}

/**
 * Build the `/request` deep link for the "Split this bill" CTA. The request
 * screen reads `bill`, `people` and `merchant` from the query.
 *
 * Rules baked in (each had a real bug):
 *  - Omit `merchant` for the "Card payment" and "Merchant" fallbacks so the
 *    request comment isn't "Bill split for Card payment".
 *  - Omit a `merchant` shaped like a payment key: a URL reaches analytics and
 *    request logs. A person's name has no shape, so the caller passes null
 *    for a payment to a Pix key.
 *  - URL-encode the merchant so reserved chars (e.g. "Tigers & Lions") can't
 *    break the query string.
 *  - Strip a leading sign so the bill can never be negative.
 */
export function buildSplitBillRequestUrl(bill: number | bigint | string, merchantName?: string | null): string {
    const merchant = shareableMerchant(merchantName)
    const merchantParam = merchant ? `&merchant=${encodeURIComponent(merchant)}` : ''
    // A split request must never carry a negative amount — strip a leading sign
    // so a stray "-15" can't seed `/request?bill=-15`. Done on the string form
    // to stay exact for bigint/string inputs.
    const positiveBill = String(bill).replace(/^-/, '')
    return `/request?bill=${encodeURIComponent(positiveBill)}&people=${DEFAULT_SPLIT_PEOPLE}${merchantParam}`
}

/** The bill in whole cents, rounded half-up, or null when it is not a positive amount. */
export function billToCents(bill: string | null): number | null {
    const match = bill ? /^(\d*)(?:\.(\d*))?$/.exec(bill) : null
    if (!match) return null
    const fraction = (match[2] ?? '').padEnd(3, '0')
    const cents = Number(match[1] || '0') * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0)
    return Number.isSafeInteger(cents) && cents > 0 ? cents : null
}

/** The counts a bill can be split between: 2 up to MAX_SPLIT_PEOPLE, and never so many that a share is 0. */
export function splitPeopleOptions(billCents: number): number[] {
    const most = Math.min(MAX_SPLIT_PEOPLE, billCents)
    return Array.from({ length: Math.max(0, most - 1) }, (_, i) => i + 2)
}

/** One person's equal share in cents, rounded down: the requester absorbs the leftover cents. */
export function splitShareCents(billCents: number, people: number): number {
    return Math.floor(billCents / people)
}

/** What the request asks for, in cents: the shares of everyone but the requester. */
export function splitRequestCents(billCents: number, people: number): number {
    return splitShareCents(billCents, people) * (people - 1)
}

/** Cents as the text the amount field holds: "15", "15.50". */
export function centsToAmountText(cents: number): string {
    const whole = Math.floor(cents / 100)
    const rest = cents % 100
    return rest ? `${whole}.${String(rest).padStart(2, '0')}` : String(whole)
}
