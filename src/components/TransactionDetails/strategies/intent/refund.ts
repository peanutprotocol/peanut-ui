import { type HistoryEntry } from '@/hooks/useTransactionHistory'
import { type TransactionStrategy, type TransactionStrategyOutput } from '../types'
import { TRANSACTION_NAME_KEYS } from '@/components/TransactionDetails/transaction-name-keys'
import { cardRefund } from './card'

// Strategy for kind=REFUND intents (any provider). Two shapes converge here:
//
//   - Rain card refunds — provider RAIN, or carrying `parentRainTxId`. These
//     mirror the card-spend refund exactly: "Refund from {merchant}", the
//     credit-card avatar, direction 'receive'. Delegate to `cardRefund` so the
//     two lanes stay identical.
//   - Every other refund — no Rain signal. A generic "Refund" credit row.
//
// Both keep direction 'receive' (drives the '+' sign) and transactionCardType
// 'refund' (drives the arrow-down-left icon + "Refund" label). The refund row
// is the *credit*; the original spend row keeps its own REFUNDED strikethrough.
export const refund: TransactionStrategy = (entry: HistoryEntry): TransactionStrategyOutput => {
    // Rain when EITHER signal is present — provider tells us directly, and
    // parentRainTxId catches older/kindless rows that predate the provider
    // field. A Manteca refund has neither, so it falls through to the
    // generic shape.
    const isRainRefund = entry.extraData?.provider === 'RAIN' || !!entry.extraData?.parentRainTxId
    if (isRainRefund) {
        return cardRefund(entry)
    }

    // A refunded QR payment comes back from the merchant or the key, as a
    // BANK_CBU payer. A returned Manteca bank withdrawal reads the literal
    // 'Refund' there, and other refunds carry no bank payer. A payer with a
    // fullName is a looked-up PIX key: that payment reads "Send" (see qrPay).
    const payer = entry.senderAccount
    const isQrRefund =
        payer?.type === 'BANK_CBU' && !!payer.identifier && payer.identifier !== 'Refund' && !payer.fullName

    return {
        direction: 'receive',
        transactionCardType: 'refund',
        refundOf: isQrRefund ? 'qr' : undefined,
        nameForDetails: 'Refund',
        nameKey: TRANSACTION_NAME_KEYS.refund,
        isPeerActuallyUser: false,
        isLinkTx: false,
    }
}
