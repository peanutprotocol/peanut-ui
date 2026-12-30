import { type HistoryEntry } from '@/hooks/useTransactionHistory'
import { type TransactionStrategy, type TransactionStrategyOutput } from '../types'
import { TRANSACTION_NAME_KEYS } from '@/components/TransactionDetails/transaction-name-keys'
import { isNegativeWireAmount, normalizeMerchantName } from '@/components/TransactionDetails/transaction-details.utils'
import { formatBrTaxId } from '@/utils/br-tax-id.utils'

export const qrPay: TransactionStrategy = (entry: HistoryEntry): TransactionStrategyOutput => {
    const raw = entry.recipientAccount?.identifier
    // A PIX key the payer looked up arrives with its owner's name: name the
    // owner and keep the key beside the name. A shared receipt gets the key masked.
    // Only a bare key is looked up (Send → Bank, or a key pasted in the scanner),
    // so this is money sent to a person and reads "Send". A scanned QR or a
    // copia e cola carries no owner and stays "Pay". The row saved on the device
    // has the owner without the key (queryPersistence).
    const ownerName = entry.recipientAccount?.fullName
    if (ownerName) {
        return {
            direction: 'send',
            transactionCardType: 'send',
            nameForDetails: normalizeMerchantName(ownerName),
            nameDetail: raw ? formatBrTaxId(raw) : undefined,
            isPeerActuallyUser: false,
            isLinkTx: false,
        }
    }
    return {
        direction: 'qr_payment',
        transactionCardType: 'pay',
        nameForDetails: raw ? normalizeMerchantName(raw) : 'Merchant',
        nameKey: raw ? undefined : TRANSACTION_NAME_KEYS.merchant,
        isPeerActuallyUser: false,
        isLinkTx: false,
    }
}

export const cardSpend: TransactionStrategy = (entry: HistoryEntry): TransactionStrategyOutput => {
    // Rain card refunds arrive as negative-amount spend auths (a credit
    // authorization booked under the same CARD_SPEND_* kinds, all of which
    // route here). BE flags them via extraData.isRefund; until that ships we
    // also detect the negative wire amount directly, so PR 1 works against
    // today's payload. Either way, render them as a refund credit.
    if (entry.extraData?.isRefund === true || isNegativeWireAmount(entry.amount)) {
        return cardRefund(entry)
    }
    const merchantName = (entry.extraData?.merchantName as string | null | undefined) ?? null
    return {
        direction: 'qr_payment',
        // Rain card-spend gets its own card type so the avatar can render
        // a credit-card icon. 'pay' is reserved for Manteca QR pays which
        // render the Mercado Pago / PIX brand mark instead.
        transactionCardType: 'card_pay',
        nameForDetails: merchantName ? normalizeMerchantName(merchantName) : 'Card payment',
        nameKey: merchantName ? undefined : TRANSACTION_NAME_KEYS.cardPayment,
        isPeerActuallyUser: false,
        isLinkTx: false,
    }
}

export const cardRefund: TransactionStrategy = (entry: HistoryEntry): TransactionStrategyOutput => {
    const merchantName = (entry.extraData?.merchantName as string | null | undefined) ?? null
    const cleaned = merchantName ? normalizeMerchantName(merchantName) : null
    return {
        direction: 'receive',
        transactionCardType: 'refund',
        refundOf: 'card',
        nameForDetails: cleaned ? `Refund from ${cleaned}` : 'Card refund',
        nameKey: cleaned ? TRANSACTION_NAME_KEYS.refundFrom : TRANSACTION_NAME_KEYS.cardRefund,
        nameParams: cleaned ? { name: cleaned } : undefined,
        isPeerActuallyUser: false,
        isLinkTx: false,
    }
}
