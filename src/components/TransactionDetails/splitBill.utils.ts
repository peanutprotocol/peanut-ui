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

/** The payer and one friend: the split a bill opens with. */
const DEFAULT_SPLIT_PEOPLE = 2
/**
 * The largest group with a stop on the slider. The stops for more people sit
 * under a finger's width apart, so a bigger group types the amount.
 */
const MAX_SPLIT_PEOPLE = 5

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
 * screen reads `bill` and `merchant` from the query, and adds `amount` once the
 * requester moves off the opening split.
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
    return `/request?bill=${encodeURIComponent(positiveBill)}${merchantParam}`
}

/** An amount in whole cents, rounded half-up, or null when it is not a positive amount. */
export function amountToCents(amount: string | null): number | null {
    const match = amount ? /^(\d*)(?:\.(\d*))?$/.exec(amount) : null
    if (!match) return null
    const fraction = (match[2] ?? '').padEnd(3, '0')
    const cents = Number(match[1] || '0') * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0)
    return Number.isSafeInteger(cents) && cents > 0 ? cents : null
}

/** One person's equal share in cents, rounded down: the requester absorbs the leftover cents. */
export function splitShareCents(billCents: number, people: number): number {
    return Math.floor(billCents / people)
}

/** What the request asks for, in cents: the shares of everyone but the requester. */
export function splitRequestCents(billCents: number, people: number): number {
    return splitShareCents(billCents, people) * (people - 1)
}

/** An equal split on the slider: how many people, and what the request then asks for. */
export interface SplitStop {
    people: number
    requestCents: number
}

/**
 * The equal splits of a bill, from 2 people up, each asking for more than the
 * one before. Shares round down, so on a bill of a few cents a larger group
 * can ask for the same or less: those have no position of their own, and
 * neither has a split whose share is 0.
 */
export function splitStops(billCents: number): SplitStop[] {
    const stops: SplitStop[] = []
    for (let people = DEFAULT_SPLIT_PEOPLE; people <= MAX_SPLIT_PEOPLE; people++) {
        const requestCents = splitRequestCents(billCents, people)
        if (requestCents > (stops.at(-1)?.requestCents ?? 0)) stops.push({ people, requestCents })
    }
    return stops
}

/** Cents as the text the amount field holds: "15", "15.50". */
export function centsToAmountText(cents: number): string {
    const whole = Math.floor(cents / 100)
    const rest = cents % 100
    return rest ? `${whole}.${String(rest).padStart(2, '0')}` : String(whole)
}
