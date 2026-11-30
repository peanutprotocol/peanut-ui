import type { RainCardOverview } from './rain'
import {
    anyRecord,
    bool,
    finite,
    list,
    narrow,
    nullable,
    optional,
    record,
    text,
    type Narrowed,
} from '@/utils/json-shape'

const CARD = record({
    id: text,
    rainCardId: text,
    last4: text,
    status: text,
    network: text,
    issuedAt: text,
    expiryMonth: finite,
    expiryYear: finite,
    hasWithdrawApproval: bool,
    hasStoredWithdrawApproval: optional(bool),
})

// Optional fields stay optional: an API before them leaves them out.
const OVERVIEW = record({
    status: record({
        hasApplication: bool,
        // null on fixtures and an API that states "none" outright
        railStatus: optional(nullable(text)),
        applicationStatus: optional(nullable(text)),
        rainUserId: optional(text),
        contractAddress: optional(text),
        coordinatorAddress: optional(text),
    }),
    // spendingPower feeds the spendable sum; the other figures are display only
    balance: nullable(
        record({
            spendingPower: finite,
            creditLimit: optional(finite),
            pendingCharges: optional(finite),
            postedCharges: optional(finite),
            balanceDue: optional(finite),
        })
    ),
    cards: list(CARD),
    balanceUnavailable: optional(bool),
    cardState: optional(text),
    pendingVerification: optional(anyRecord),
    verificationContext: optional(anyRecord),
})

/**
 * The body of GET /rain/cards. `response.json()` is untyped: without this
 * check a `{}` or a body without `cards` crashed every card screen on
 * `status.hasApplication` and `cards.some` (Release 171 chaos test).
 */
export const parseRainCardOverview = (value: unknown): Narrowed<RainCardOverview> => narrow(value, OVERVIEW)
