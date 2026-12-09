import type { PixPayment } from '@/services/pix'

const FINAL_STATES: ReadonlySet<PixPayment['state']> = new Set(['paid', 'refunded', 'cancelled', 'needs_support'])

/**
 * Whether a Pix QR payment's read can still change: no answer yet, or a state the API can still
 * move (a refund in progress included). Only an open read is polled, or read again on a history push.
 */
export function isPixPaymentOpen(payment: Pick<PixPayment, 'state'> | undefined): boolean {
    return !payment || !FINAL_STATES.has(payment.state)
}
