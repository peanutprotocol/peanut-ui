import { EQrType } from '@/components/Global/DirectSendQR/utils'
import { CARD_COMPARISON_CURRENCIES } from '@/constants/payment.consts'

/**
 * Calculate savings in cents vs paying with a foreign card, given a markup
 * fraction (`cardCost = peanutCost × (1 + markupRate)`). Caller is responsible
 * for sourcing a live markup from `useCardMarkupRate`.
 */
export function calculateSavingsInCents(
    usdAmount: string | null | undefined,
    markupRate: number | null | undefined
): number {
    if (!usdAmount || !markupRate || !Number.isFinite(markupRate) || markupRate <= 0) return 0
    const parsedUsd = parseFloat(usdAmount)
    if (!Number.isFinite(parsedUsd) || parsedUsd <= 0) return 0
    const savingsAmount = parsedUsd * markupRate
    return Math.round(savingsAmount * 100)
}

/**
 * Convert a card-cost markup (`(card - peanut) / peanut`) into the integer
 * percentage saved relative to the card bill (`(card - peanut) / card =
 * markup / (1 + markup)`), matching `product/pricing.md` § card-comparison
 * rule. Returns `0` when there is no positive saving.
 */
export function markupToSavingsPercent(markupRate: number | null | undefined): number {
    if (!markupRate || !Number.isFinite(markupRate) || markupRate <= 0) return 0
    return Math.round((markupRate / (1 + markupRate)) * 100)
}

/**
 * Whether a "vs card" comparison is meaningful for this currency. Only true
 * for currencies with a real card-vs-local-rail gap (ARS today; never BRL).
 */
export function hasCardMarkupComparison(currencyCode: string | null | undefined): boolean {
    if (!currencyCode) return false
    return CARD_COMPARISON_CURRENCIES.has(currencyCode.toUpperCase())
}

/**
 * Check if QR payment is for Argentina (Manteca only)
 * @param qrType QR code type from URL parameter
 * @param paymentProcessor Payment processor ('MANTECA' | null)
 * @returns true if this is a Manteca QR payment in Argentina
 */
export function isArgentinaMantecaQrPayment(qrType: string | null, paymentProcessor: 'MANTECA' | null): boolean {
    if (paymentProcessor !== 'MANTECA') return false
    return qrType === EQrType.MERCADO_PAGO || qrType === EQrType.ARGENTINA_QR3
}

/**
 * Stable per-scan idempotency key for `/manteca/qr-payment/init`.
 *
 * The init POST creates a real Manteca price lock, and the client retries it on
 * timeout — the one case where the server may well have succeeded. This key is
 * what lets the backend replay that lock instead of minting a second one, so it
 * MUST be identical across every retry of one scan and different across scans.
 *
 * Derived rather than random so it also survives a remount. Every input is
 * HASHED rather than embedded: `qrCode` because a payment destination can
 * encode a Pix key (CPF, email, phone) that has no business becoming a durable
 * cache key, and `timestamp` because it comes straight off an untrusted URL
 * parameter — a long enough `t` would push the composed key past the backend's
 * 200-character bound, where it is dropped, silently restoring the very
 * duplicate-lock behaviour this exists to prevent.
 *
 * `amount` is part of the identity: an open-amount QR re-inits with the user's
 * number, and a different amount is a genuinely different lock.
 */
export function qrInitIdempotencyKey(input: {
    qrCode: string
    timestamp: string | null
    amount?: string
    /** Set by a controller-recovery re-quote: the SAME scan deliberately needs a
     *  NEW lock, so the key must not replay the one that just became unusable.
     *  Stable per recovery event, so that quote's own retries still replay. */
    replacement?: string
}): string {
    const base = [input.timestamp ?? '', input.qrCode, input.amount ?? ''].join('\u0000')
    const canonical = input.replacement === undefined ? base : `${base}\u0000${input.replacement}`
    // Two independently seeded 64-bit halves; the separator is a byte that
    // cannot appear in any of the fields, so adjacent values can never blur.
    return `${fnv1a64(canonical)}${fnv1a64(`${canonical.length}\u0000${canonical}`)}`
}

/** FNV-1a over 64 bits, as two 32-bit halves with different offsets. */
export function fnv1a64(value: string): string {
    let h1 = 0x811c9dc5
    let h2 = 0x01000193
    for (let i = 0; i < value.length; i++) {
        const c = value.charCodeAt(i)
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
        h2 = Math.imul(h2 ^ c, 0x811c9dc5) >>> 0
    }
    return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}

export function qrPaymentDisplayStatus(
    status: string | undefined
): 'completed' | 'cancelled' | 'refunded' | 'failed' | 'processing' {
    switch (status?.toUpperCase()) {
        case 'COMPLETED':
            return 'completed'
        case 'CANCELLED':
            return 'cancelled'
        case 'REFUNDED':
            return 'refunded'
        case 'FAILED':
            return 'failed'
        default:
            return 'processing'
    }
}
