// The two transaction-row taxonomies, shared by components, strategies, and
// utils. They live here (not in a component file, per the repo export rules)
// so importing a type never drags a component module along — history.utils
// importing from TransactionDetailsHeaderCard used to create a type-only
// import cycle (utils → component → … → utils).
//
// The taxonomies are deliberately distinct, not a duplicated enum:
//   - `TransactionDirection` = how the balance moved (semantic axis; drives
//     the +/- sign and receipt wording).
//   - `TransactionType` = what the feed row displays (presentation axis;
//     drives icon, label, and avatar). It has members with no direction
//     counterpart — e.g. `card_pay` exists so the avatar can render a
//     credit-card icon while the direction stays `qr_payment`.
// Every strategy picks one of each (see strategies/types.ts).

import type { PixDeposit } from '@/services/pix'

export type TransactionDirection =
    | 'send'
    | 'receive'
    | 'request_sent'
    | 'request_received'
    | 'withdraw'
    | 'add'
    | 'bank_withdraw'
    | 'bank_claim'
    | 'bank_deposit'
    | 'bank_request_fulfillment'
    | 'claim_external'
    | 'qr_payment'

/** What a refund credit gave back, for the refunds where the data says. */
export type RefundedPayment = 'card' | 'qr'

export type TransactionType =
    | 'send'
    | 'withdraw'
    | 'add'
    | 'request'
    | 'cashout'
    | 'receive'
    | 'bank_withdraw'
    | 'bank_deposit'
    | 'bank_request_fulfillment'
    | 'claim_external'
    | 'bank_claim'
    | 'pay'
    // Rain card-spend / card-refund. Distinct from 'pay' (Manteca QR pay)
    // so the avatar logic can render a credit-card icon instead of the
    // Mercado Pago / PIX brand mark or the generic wallet fallback.
    | 'card_pay'
    // Refund credit rows — Rain card refunds (negative-amount spend auths or
    // kind=REFUND) and Manteca QR-pay refunds. Direction stays 'receive' (so
    // the balance-change sign is '+'); this presentation type drives the
    // arrow-down-left icon + "Refund" label and keeps the row visually
    // distinct from a plain 'receive'.
    | 'refund'

/** Why the bank sent a deposit back (peanut-api-ts `DepositReturnReasonCode`).
 *  `other` gets the general explanation. */
export type DepositReturnReasonCode = NonNullable<PixDeposit['returnReason']>

/** The network-fee row of a receipt. `pending`: the fee is not settled yet;
 *  `amountDisplay`, when present, is the quote the confirm screen showed,
 *  rendered as an estimate ('≈ $1.43'). `sponsored`: the user paid none.
 *  `charged`: `amountDisplay` is what came out of the withdrawal ('$1.43',
 *  '< $0.01'). */
export type NetworkFeeDetails =
    | { state: 'pending'; amountDisplay?: string }
    | { state: 'sponsored'; amountDisplay?: undefined }
    | { state: 'charged'; amountDisplay: string }

/** Where a receipt renders. `drawer`: the transaction details drawer.
 *  `page`: a screen of its own (the public receipt page, the native receipt
 *  page, a receipt inside a flow). Some rows belong to one surface only. */
export type ReceiptSurface = 'drawer' | 'page'
