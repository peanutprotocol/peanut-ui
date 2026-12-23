import { buildSplitBillRequestUrl, splitPayeeOutsideUrl, type SplitBillPayment } from './splitBill.utils'
import { leaveSplitPayee } from './splitBillPayee'

/** The link "Split this bill" opens. The payee it must not name is left for the request screen in session storage. */
export function startBillSplit(userId: string | undefined, payment: SplitBillPayment): string {
    const name = splitPayeeOutsideUrl(payment)
    return buildSplitBillRequestUrl(payment, userId && name ? leaveSplitPayee(userId, name) : undefined)
}
