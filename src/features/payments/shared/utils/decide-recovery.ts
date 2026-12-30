// Mirrors the recovery actions of verification/tla/ChargeSendFlow.tla (Fixed = TRUE).
import type { Hash } from 'viem'
import type { UserOpOutcome } from '@/utils/userop-outcome'
import { isPastWaitWindow, type PendingChargeSend, type SendOrderRead } from './pending-charge-send'

/** How long recovery waits between two reads of the order and the chain. */
export const RECOVERY_INTERVAL_MS = 3_000

export interface RecoveryRead {
    /** The marker as saved when this round began. */
    send: PendingChargeSend
    /** The order as its owner reports it; null when the read failed. */
    order: Pick<SendOrderRead, 'state' | 'txHash'> | null
    /** What the chain says of each of `send.userOps`, in order; absent until read. */
    outcomes?: UserOpOutcome[]
    /** The flow books a hash it found (`recordPayment`). */
    canRecord: boolean
    /** This recovery already tried to book the hash once. */
    recordTried: boolean
    /** Every tap opens a new order (a send link: a new deposit), so Pay again never repeats this one. */
    newOrderPerSend?: boolean
    now: number
    /** When this recovery stops waiting and shows the confirming screen. */
    deadline: number
}

/**
 * What recovery does next. The names are the model's actions; `ReadUserOps`,
 * `ReadOrder` and `Wait` are steps inside one model action.
 * - `Recover`: proof. The order is booked (`completed`), nothing moved (`not-sent`), or
 *   the order's owner gave the money back (`returned`).
 * - `RecoverRecord`: money moved and the order is unbooked: book the hash.
 * - `RecoverTimeout`: the deadline passed, money moved into a closed order, or
 *   money moved and the wait window passed: the confirming screen shows and
 *   the marker stays (`sent` once money moved, else `in-flight`).
 * - `ReleaseWarned`: no proof and no known transfer past the wait window: Pay
 *   comes back with the "could not be confirmed" error (`unconfirmed`).
 * - `ReleaseSent`: a known transfer past the wait window, in a flow where each
 *   tap opens a new order: it shows as sent, and Pay comes back for a new
 *   order. This one is never sent again.
 * - `ReadUserOps`: no hash is known: read each saved op on chain, then decide again.
 * - `ReadOrder`: `RecoverTimeout` with a hash the order was read without: its owner may name the
 *   money it gave back only by that hash, so read the order once more with it.
 * - `Wait`: read the order and the chain again after {@link RECOVERY_INTERVAL_MS}.
 *
 * `foundTxHash` is a hash the marker does not hold yet: save it before acting.
 */
export type RecoveryAction = (
    | { action: 'Recover'; outcome: 'completed'; txHash?: Hash }
    | { action: 'Recover'; outcome: 'not-sent' | 'returned'; txHash?: undefined }
    | { action: 'RecoverRecord'; txHash: Hash }
    | { action: 'RecoverTimeout'; outcome: 'sent'; txHash: Hash }
    | { action: 'RecoverTimeout'; outcome: 'in-flight'; txHash?: undefined }
    | { action: 'ReleaseWarned' }
    | { action: 'ReleaseSent'; txHash: Hash }
    | { action: 'ReadUserOps' }
    | { action: 'ReadOrder' }
    | { action: 'Wait' }
) & { foundTxHash?: Hash }

/** Each saved op is proven never to run, so nothing moved through the chain. */
function opsProvenUnsent(ops: PendingChargeSend['userOps'], outcomes: UserOpOutcome[]) {
    // A nonce another saved op of this send was mined with (it reverted): an
    // op of the same nonce without a receipt can never run.
    const minedNonces = new Set(ops.filter((_op, i) => outcomes[i] === 'reverted').map((op) => op.nonce))
    // `not-found` may still run, and `unknown` (a read failed) proves nothing
    return outcomes.every(
        (outcome, i) => outcome === 'reverted' || (outcome === 'nonce-spent' && minedNonces.has(ops[i].nonce))
    )
}

export function decideRecovery(
    read: RecoveryRead & { outcomes: UserOpOutcome[] }
): Exclude<RecoveryAction, { action: 'ReadUserOps' }>
export function decideRecovery(read: RecoveryRead): RecoveryAction
export function decideRecovery({
    send,
    order,
    outcomes,
    canRecord,
    recordTried,
    newOrderPerSend,
    now,
    deadline,
}: RecoveryRead): RecoveryAction {
    if (order?.state === 'completed')
        return { action: 'Recover', outcome: 'completed', txHash: send.txHash ?? order.txHash }
    // the transfer is undone, so Pay again repeats nothing, whatever the chain says of it
    if (order?.state === 'returned') return { action: 'Recover', outcome: 'returned' }

    let txHash = send.txHash
    let foundTxHash: Hash | undefined
    // the order's owner holds the transfer: the money moved in it
    if (!txHash && order?.txHash) txHash = foundTxHash = order.txHash
    if (!txHash) {
        if (!outcomes) return { action: 'ReadUserOps' }
        const executed = outcomes.find((outcome) => typeof outcome === 'object')
        if (executed) {
            txHash = foundTxHash = executed.executed
        } else if (
            opsProvenUnsent(send.userOps, outcomes) &&
            // an op without a hash cannot be read
            !send.untrackedBroadcast &&
            // the backend owns its broadcast: only its closed order proves it
            (!send.backendBroadcast || order?.state === 'closed')
        ) {
            return { action: 'Recover', outcome: 'not-sent' }
        }
    }

    const found = foundTxHash ? { foundTxHash } : {}
    const pastWaitWindow = isPastWaitWindow(send, now)
    if (txHash) {
        // Money left the wallet, so Pay never comes back for this order, not
        // even past the wait window: that would send it twice. The confirming
        // screen sends the payer to support if it never shows, and a closed
        // order cannot book it. An order read without this hash is read once
        // more first: it may say that the money is back.
        const sent = foundTxHash
            ? ({ action: 'ReadOrder', foundTxHash } as const)
            : ({ action: 'RecoverTimeout', outcome: 'sent', txHash } as const)
        if (order?.state === 'closed') return sent
        // `unbooked` means no payment was recorded. The owner answers a
        // repeated hash idempotently, so every recovery tries once more.
        if (canRecord && order?.state === 'unbooked' && !recordTried) {
            return { action: 'RecoverRecord', txHash, ...found }
        }
        // Checkout polls the individual ledger entries. Hand it the marker once recording was attempted.
        if (send.paidUsdAtSend !== undefined && (recordTried || order?.state === 'settling')) return sent
        // A flow whose every tap opens a new order lets the payer start one;
        // a hold on it would block every later order for good.
        if (pastWaitWindow && newOrderPerSend) return { action: 'ReleaseSent', txHash, ...found }
        return pastWaitWindow || now + RECOVERY_INTERVAL_MS > deadline ? sent : { action: 'Wait', ...found }
    }
    // Nothing proved either way within a day: Pay comes back, with the warning.
    if (pastWaitWindow && send.paidUsdAtSend === undefined) return { action: 'ReleaseWarned' }
    if (now + RECOVERY_INTERVAL_MS > deadline) return { action: 'RecoverTimeout', outcome: 'in-flight' }
    return { action: 'Wait' }
}
