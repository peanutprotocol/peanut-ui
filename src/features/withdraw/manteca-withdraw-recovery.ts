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
    extraData?: { provider?: string; kind?: string; isRefund?: boolean }
}

/** What the booked withdrawal says it paid, and to whom. A recovered success has no quote, so it shows these. */
export type BookedMantecaWithdrawal = Pick<MantecaHistoryRow, 'amount' | 'currency' | 'recipientAccount'>

export type MantecaReadDestination = { kind: 'loading' } | { kind: 'resolved'; destination: string | null }

/**
 * Resolve the destination identifier used to correlate a held Manteca
 * withdrawal against `/users/history`.
 *
 * - Saved-account hold while `user.accounts` is still hydrating → `'loading'`
 *   so recovery waits (`settling`) instead of degrading `destination` to `null`.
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

/**
 * Pure classification of `/users/history` rows for Manteca withdrawal recovery.
 *
 * When `destination` is `null` (an unsaved destination or a deleted saved
 * account), we cannot distinguish this device's lost-answer send from a
 * withdrawal made on another device — stay `settling` so another device's
 * completed withdrawal never clears this guard or renders as this send's
 * success (chain `ReadUserOps` / Rain preparation status still prove
 * `not-sent` when nothing moved).
 */
export function classifyMantecaHistoryEntries(
    entries: readonly MantecaHistoryRow[],
    destination: string | null,
    showBooked: (booked: BookedMantecaWithdrawal) => void
): SendOrderRead {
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
 * The 5xx labels `complete-with-signed-tx` answers after it broadcast the
 * funding leg, when the Manteca order failed or was cancelled. The order POST
 * may still have reached Manteca, so the outcome is not final.
 */
const AFTER_BROADCAST_FAILURES: ReadonlySet<string> = new Set(['Manteca withdraw failed', 'Withdraw cancelled'])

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
 * over instead of clearing the pay guard. Any other 4xx is a refusal before
 * anything moved, so it stays final.
 */
export function isAmbiguousMantecaSubmitResult(result: { error?: string; code?: string; status?: number }): boolean {
    return (
        result.error === 'Unexpected error' ||
        (result.status !== undefined &&
            result.status >= 500 &&
            result.error !== undefined &&
            AFTER_BROADCAST_FAILURES.has(result.error)) ||
        isSubmitStillConfirming(result) ||
        result.code === 'USER_OP_RECEIPT_TIMEOUT'
    )
}
