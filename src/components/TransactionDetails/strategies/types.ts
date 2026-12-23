// Per-kind strategy contract for transactionTransformer's pre-globals
// switch. Each strategy decides direction + card type + counterparty
// name + a few flags from the row's shape; the post-strategy code in
// mapTransactionDataForDrawer handles status mapping, reaper override,
// derived fields (explorer URL, token logos, initials).
//
// Strategies are pure functions of HistoryEntry — no DOM, no fetches,
// no mutable state. Tests import them directly.

import {
    type RefundedPayment,
    type TransactionDirection,
    type TransactionType as TransactionCardType,
} from '@/components/TransactionDetails/transaction-types'
import { type TransactionNameKey } from '@/components/TransactionDetails/transaction-name-keys'
import { type IconStatusType } from '@/components/Global/Badges/Badge'
import { type HistoryEntry } from '@/hooks/useTransactionHistory'
import type { Person } from '@/lib/person/person.types'

export interface TransactionStrategyOutput {
    direction: TransactionDirection
    transactionCardType: TransactionCardType
    nameForDetails: string
    /**
     * Set when `nameForDetails` is an FE-generated label ('Card payment',
     * 'Bank Account', …) rather than counterparty data. Render sites localize
     * via `t(nameKey, nameParams)` and keep `nameForDetails` as the fallback.
     * Dynamic parts (merchant/user names) travel in `nameParams`, not copy.
     */
    nameKey?: TransactionNameKey
    nameParams?: Record<string, string>
    /** What identifies the counterparty beside its name, e.g. the PIX key a
     *  payment's owner was looked up by. Shown in the drawer title and on the
     *  receipt, not in the activity list. */
    nameDetail?: string
    isPeerActuallyUser: boolean
    isLinkTx: boolean
    fullName?: string
    showFullName?: boolean
    /**
     * The counterparty as a Peanut user, built from whichever account this
     * strategy already reads for the name. Only set on branches with a real
     * person behind them; the transformer drops it again whenever
     * `isPeerActuallyUser` turns out false.
     */
    peer?: Person | null
    /** Refunds only. Unset when the data does not say what was refunded. */
    refundOf?: RefundedPayment
    /** Optional override; most strategies leave status mapping to the global mapper. */
    uiStatus?: IconStatusType
}

export type TransactionStrategy = (entry: HistoryEntry) => TransactionStrategyOutput
