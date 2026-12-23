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

/** What a receipt calls a payment whose payee is unknown: a placeholder, not a name. */
const UNNAMED_PAYEES = ['Card payment', 'Merchant']

/** The payment a bill is split from, as the receipt and the QR success screen know it. */
export interface SplitBillPayment {
    /** The history kind: QR_PAY, CARD_SPEND_CLEAR… */
    kind: string | undefined
    /** What was paid, in dollars. */
    amount: number | bigint | string
    /** Who was paid, as the screen names them. */
    payeeName: string | null | undefined
}

/**
 * The payee as the link may name them, or null. A URL reaches analytics and
 * request logs, so it never names a person.
 *
 * Only a card spend names a business: the card network's merchant. A QR
 * payment never does as far as the app can tell. Its name is whatever the
 * code or the key's owner lookup says, and a person can be behind a Pix key, a
 * Pix code or a Mercado Pago code alike. The receipt gets no field that tells
 * a shop from a person, so no QR payment carries a name: the request screen
 * gets it from session storage instead (`startBillSplit`).
 */
function shareableMerchant(payment: SplitBillPayment): string | null {
    return isCardKind(payment.kind) ? knownPayee(payment) : null
}

const isCardKind = (kind: string | undefined) => kind === 'CARD_SPEND_AUTH' || kind === 'CARD_SPEND_CLEAR'

function knownPayee({ payeeName }: SplitBillPayment): string | null {
    const name = payeeName?.trim()
    return name && !UNNAMED_PAYEES.includes(name) ? name : null
}

/**
 * Whether a payee's name is really a payment key. A bare Pix key payment
 * names its payee by the key itself, cut to 25 characters (pixKeyToBRCode),
 * so a cut email or random key is told by its length without a space. Errs on
 * the side of dropping a real name: that only leaves the comment empty.
 */
function looksLikePaymentKey(name: string): boolean {
    // an email, whole or cut after the @
    if (/\S@/.test(name)) return true
    // a random key (UUID), or any key cut at 25 characters
    if (/^\S{25,}$/.test(name)) return true
    // an Argentine alias (juan.perez.mp)
    if (/^[\w-]+(\.[\w-]+)+$/.test(name)) return true
    // a CPF, CNPJ, CVU or phone, punctuated or masked, also beside a name: a Brazilian sole trader is
    // registered as "FULL NAME 11144477735" or "12.345.678 FULL NAME"
    return (name.match(/[\d*•X][\d*•X\s().+/-]*/gi) ?? []).some(
        (run) => run.replace(/[^\d*•X]/gi, '').length >= 6 && /\d/.test(run)
    )
}

/** The name the request comment may use although the link must not carry it, or null. Never a payment key. */
export function splitPayeeOutsideUrl(payment: SplitBillPayment): string | null {
    const name = isCardKind(payment.kind) ? null : knownPayee(payment)
    return name && !looksLikePaymentKey(name) ? normalizeMerchantName(name) : null
}

/**
 * Build the `/request` deep link for the "Split this bill" CTA. The one place
 * that decides what the link says about a payment: every entry point hands
 * over the payment as it is. The request screen reads `bill` and `merchant`
 * from the query, and adds `amount` once the requester moves off the opening
 * split. `payeeId` names the payee left in session storage, for a payment whose
 * payee the link must not name (`startBillSplit`).
 *
 *  - The merchant is URL-encoded, so reserved chars ("Tigers & Lions") can't
 *    break the query string.
 *  - A leading sign is stripped, so the bill can never be negative. Done on
 *    the string form to stay exact for bigint and string inputs.
 */
export function buildSplitBillRequestUrl(payment: SplitBillPayment, payeeId?: string): string {
    const merchant = shareableMerchant(payment)
    const merchantParam = merchant ? `&merchant=${encodeURIComponent(merchant)}` : ''
    const bill = String(payment.amount).replace(/^-/, '')
    const payeeParam = payeeId ? `&payee=${encodeURIComponent(payeeId)}` : ''
    return `/request?bill=${encodeURIComponent(bill)}${merchantParam}${payeeParam}`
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
