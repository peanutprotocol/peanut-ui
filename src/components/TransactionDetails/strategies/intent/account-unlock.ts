// The account unlock payment to Peanut and its refund. The API names the other side "Peanut", never the company
// account behind it.

import { EHistoryUserRole, type HistoryEntry } from '@/hooks/useTransactionHistory'
import { TRANSACTION_NAME_KEYS } from '@/components/TransactionDetails/transaction-name-keys'
import { p2pSendOrRequestFulfill } from './p2p-send'
import { type TransactionStrategyOutput } from '../types'

export const accountUnlock = (entry: HistoryEntry): TransactionStrategyOutput => {
    const out = p2pSendOrRequestFulfill(entry)
    // the company account's own view keeps the name of the person who paid
    const payerView = (entry.extraData?.companyCharge === 'unlock') === (entry.userRole === EHistoryUserRole.SENDER)
    if (!payerView) return out
    return {
        ...out,
        nameKey:
            entry.extraData?.companyCharge === 'unlock'
                ? TRANSACTION_NAME_KEYS.accountUnlock
                : TRANSACTION_NAME_KEYS.accountUnlockRefund,
        // beside the title on the receipt and in the PDF; the Activity row leads with Peanut's logo
        nameDetail: out.nameForDetails,
        isPeerActuallyUser: false,
        peer: null,
    }
}
