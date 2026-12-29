import { API_ERROR_CODES } from '@/services/api-error'
import { TransactionIntentStatus } from '@/constants/api-enums.generated'
import type { SendOrderRead } from '@/features/payments/shared/utils/pending-charge-send'

/** What `/users/history` returns for a Manteca offramp row. */
export interface MantecaHistoryRow {
    status?: string
    /** USD, as the withdrawal debited it; '0' when the ledger has no leg yet. */
    amount?: string
    currency?: { amount?: string; code?: string }
    recipientAccount?: { identifier?: string; type?: string }
    /** `refundedTxHash`: on a refund, the transfer whose money it gives back; an older API does not send it. */
    extraData?: { provider?: string; kind?: string; isRefund?: boolean; refundedTxHash?: string }
}

/** What the booked withdrawal says it paid, and to whom. A recovered success has no quote, so it shows these. */
export type BookedMantecaWithdrawal = Pick<MantecaHistoryRow, 'amount' | 'currency' | 'recipientAccount'>

export type MantecaReadDestination = { kind: 'loading' } | { kind: 'resolved'; destination: string | null }

/**
 * Resolve the destination identifier used to correlate a held Manteca
 * withdrawal against `/users/history`.
 *
 * - Saved-account hold before the live /users/me answer → `'loading'` so
 *   recovery waits (`settling`) instead of degrading `destination` to `null`:
 *   the profile saved on the device holds no bank accounts. MantecaWithdrawRecovery.tla
 *   takes `accountsLoaded` as an input; the caller only decides which profile read feeds it.
 * - Saved-account hold once loaded → matched account's lowercased identifier
 *   (or `null` if the saved account was deleted).
 * - Unsaved (`new`) hold → `null`.
 */
export function resolveMantecaReadDestination(input: {
    heldAccountId: string | null
    accountsLoaded: boolean
    accounts: ReadonlyArray<{ id: string; identifier: string }> | undefined
}): MantecaReadDestination {
    if (input.heldAccountId && !input.accountsLoaded) return { kind: 'loading' }
    if (!input.heldAccountId) return { kind: 'resolved', destination: null }
    const identifier =
        input.accounts?.find((account) => account.id === input.heldAccountId)?.identifier.toLowerCase() ?? null
    return { kind: 'resolved', destination: identifier }
}

const CLOSED_MANTECA_STATUSES: ReadonlySet<string> = new Set([
    TransactionIntentStatus.FAILED,
    TransactionIntentStatus.CANCELLED,
    TransactionIntentStatus.REFUNDED,
])

const isCompletedRefundOf = ({ status, extraData }: MantecaHistoryRow, txHash: string) =>
    extraData?.provider === 'MANTECA' &&
    extraData.isRefund === true &&
    status === TransactionIntentStatus.COMPLETED &&
    extraData.refundedTxHash?.toLowerCase() === txHash.toLowerCase()

/**
 * Pure classification of `/users/history` rows for Manteca withdrawal recovery.
 *
 * When `destination` is `null` (an unsaved destination or a deleted saved
 * account), we cannot distinguish this device's lost-answer send from a
 * withdrawal made on another device — stay `settling` so another device's
 * completed withdrawal never clears this guard or renders as this send's
 * success (chain `ReadUserOps` / Rain preparation status still prove
 * `not-sent` when nothing moved).
 *
 * The completed refund of this send's own transfer (`txHash`) says `returned`,
 * whatever the destination. A closed row alone never does: it does not say
 * where the money is, and its order may still exist.
 */
export function classifyMantecaHistoryEntries(
    entries: readonly MantecaHistoryRow[],
    destination: string | null,
    showBooked: (booked: BookedMantecaWithdrawal) => void,
    txHash?: string
): SendOrderRead {
    if (txHash && entries.some((row) => isCompletedRefundOf(row, txHash))) return { state: 'returned' }
    if (destination === null) return { state: 'settling' }
    const withdrawals = entries.filter(
        (row) =>
            row.extraData?.provider === 'MANTECA' &&
            row.extraData.kind === 'OFFRAMP' &&
            !row.extraData.isRefund &&
            row.recipientAccount?.identifier?.toLowerCase() === destination
    )
    if (withdrawals.length !== 1) return { state: 'settling' }
    const { status, amount, currency, recipientAccount } = withdrawals[0]
    if (status === TransactionIntentStatus.COMPLETED) {
        return { state: 'completed', show: () => showBooked({ amount, currency, recipientAccount }) }
    }
    return status !== undefined && CLOSED_MANTECA_STATUSES.has(status) ? { state: 'closed' } : { state: 'settling' }
}

/**
 * What the user reads when Manteca refused the withdrawal after its USDC arrived
 * (peanut-api-ts src/manteca/order-evidence.ts, `refusedWithdrawCode`). The API
 * sends these codes only when no order exists and the refund is on record, so the
 * answer is final although the money moved.
 */
const REFUSED_AFTER_FUNDING: ReadonlyMap<
    string | undefined,
    'errors.refusedCurrency' | 'errors.refusedTaxId' | 'errors.refused'
> = new Map([
    [API_ERROR_CODES.MANTECA_WITHDRAW_REFUSED_CURRENCY, 'errors.refusedCurrency'],
    [API_ERROR_CODES.MANTECA_WITHDRAW_REFUSED_TAX_ID, 'errors.refusedTaxId'],
    [API_ERROR_CODES.MANTECA_WITHDRAW_REFUSED, 'errors.refused'],
])

/** The `withdraw` message of a refusal after funding; undefined for any other answer. */
export const refusedAfterFundingMessage = (code: string | undefined) => REFUSED_AFTER_FUNDING.get(code)

/**
 * 5xx responses from `complete-with-signed-tx` proven to occur before broadcast
 * or after a confirmed on-chain revert (peanut-api-ts `src/routes/manteca/withdraw.ts`).
 *
 * `MANTECA_TEMPORARILY_UNAVAILABLE` is intentionally excluded: `mantecaPublicError`
 * also emits it post-broadcast when a corporate account refuses after UserOp
 * funding, so it must fail closed and route to recovery.
 *
 * Every other 5xx (including `Manteca withdraw failed`, `Withdraw cancelled`,
 * `Unexpected error`, Fastify unhandled 500s, proxy JSON 502/503/504 bodies,
 * or any newly added 5xx) fails closed and routes to recovery so `pendingSend`
 * is never cleared while signed funds may have moved.
 */
const DEFINITE_PRE_BROADCAST_5XX_CODES: ReadonlySet<string> = new Set([
    API_ERROR_CODES.USER_OP_REVERTED,
    API_ERROR_CODES.USER_OP_REJECTED,
    API_ERROR_CODES.PROVIDER_REJECTED,
    API_ERROR_CODES.PROVIDER_UNAVAILABLE,
    API_ERROR_CODES.MANTECA_KYC_REQUIRED,
    API_ERROR_CODES.MANTECA_ACCOUNT_REJECTED,
    API_ERROR_CODES.MANTECA_SENDER_REJECTED,
])

const DEFINITE_PRE_BROADCAST_5XX_ERRORS: ReadonlySet<string> = new Set([
    'CLAIM_STORE_UNAVAILABLE',
    'Failed to broadcast UserOp',
])

function isDefinitePreBroadcast5xx(result: { error?: string; code?: string }): boolean {
    return (
        (result.code !== undefined && DEFINITE_PRE_BROADCAST_5XX_CODES.has(result.code)) ||
        (result.error !== undefined && DEFINITE_PRE_BROADCAST_5XX_ERRORS.has(result.error))
    )
}

/**
 * The 409s a signed-funding submit answers while a send for it may still move money
 * (peanut-api-ts src/routes/manteca/withdraw.ts, also through POST /pix/withdraw/submit):
 * the funding attempt is confirming (`FUNDING_PENDING_CONFIRMATION`), the card leg is
 * (`WITHDRAWAL_PENDING_CONFIRMATION`, Rain's answer passed through), or the card
 * reservation moved after a send may have started elsewhere (no code, only this text).
 */
const STILL_CONFIRMING_CODES: ReadonlySet<string> = new Set([
    API_ERROR_CODES.FUNDING_PENDING_CONFIRMATION,
    API_ERROR_CODES.WITHDRAWAL_PENDING_CONFIRMATION,
])
const RAIN_RESERVATION_LOST = 'Rain reservation expired or no longer owned'

/** A 4xx that does not prove "nothing sent": the submit's funding may still land. */
export function isSubmitStillConfirming(answer: { code?: string; error?: string }): boolean {
    return (
        (answer.code !== undefined && STILL_CONFIRMING_CODES.has(answer.code)) || answer.error === RAIN_RESERVATION_LOST
    )
}

/**
 * Whether a Manteca withdraw response represents an ambiguous outcome where the
 * signed UserOp / funding leg may have moved on-chain and recovery must take
 * over instead of clearing the pay guard.
 *
 * Fails closed on `408` and any `5xx` that is neither proven pre-broadcast /
 * reverted nor a refusal with its refund on record.
 * Any other 4xx is a refusal before anything moved, so it stays final.
 */
export function isAmbiguousMantecaSubmitResult(result: { error?: string; code?: string; status?: number }): boolean {
    return (
        result.error === 'Unexpected error' ||
        result.status === 408 ||
        (result.status !== undefined &&
            result.status >= 500 &&
            !isDefinitePreBroadcast5xx(result) &&
            !REFUSED_AFTER_FUNDING.has(result.code)) ||
        isSubmitStillConfirming(result) ||
        result.code === 'USER_OP_RECEIPT_TIMEOUT'
    )
}
