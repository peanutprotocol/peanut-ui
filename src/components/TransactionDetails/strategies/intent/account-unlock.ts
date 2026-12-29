// What a person pays Peanut itself (the account unlock, a bank account) and its refund. The API names the other
// side "Peanut", never the company account behind it.

import { EHistoryUserRole, type HistoryEntry } from '@/hooks/useTransactionHistory'
import { TRANSACTION_NAME_KEYS, type TransactionNameKey } from '@/components/TransactionDetails/transaction-name-keys'
import type { CompanyCharge } from '@/utils/history.utils'
import { p2pSendOrRequestFulfill } from './p2p-send'
import { type TransactionStrategyOutput } from '../types'

const NAME_KEYS: Record<CompanyCharge, TransactionNameKey> = {
    unlock: TRANSACTION_NAME_KEYS.accountUnlock,
    unlock_refund: TRANSACTION_NAME_KEYS.accountUnlockRefund,
    bank_account: TRANSACTION_NAME_KEYS.bankAccountPayment,
    bank_account_refund: TRANSACTION_NAME_KEYS.bankAccountRefund,
}

export const accountUnlock = (entry: HistoryEntry): TransactionStrategyOutput => {
    const out = p2pSendOrRequestFulfill(entry)
    // the company account's own view keeps the name of the person who paid
    const charge = entry.extraData?.companyCharge
    const isPayment = charge === 'unlock' || charge === 'bank_account'
    const nameKey = charge && NAME_KEYS[charge]
    const payerView = isPayment === (entry.userRole === EHistoryUserRole.SENDER)
    // a charge this build does not know keeps the name the API sends
    if (!payerView || !nameKey) return out
    return {
        ...out,
        nameKey,
        // beside the title on the receipt and in the PDF; the Activity row leads with Peanut's logo
        nameDetail: out.nameForDetails,
        isPeerActuallyUser: false,
        peer: null,
    }
}
