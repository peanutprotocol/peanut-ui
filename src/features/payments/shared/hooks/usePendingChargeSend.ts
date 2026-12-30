'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Address, Hash } from 'viem'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/context/authContext'
import { setStuckFlowBusy } from '@/features/stuck-detector/signalStore'
import { isDefinitiveSendRefusal, spendMayHaveBroadcast, type SpendBroadcast } from '@/hooks/wallet/spendBroadcast'
import { isUserOpRevertedError } from '@/utils/userop-rescue.utils'
import { readUserOpOutcome, resumeUnlockOperation } from '@/utils/userop-outcome'
import { UnlockBindRefusedError } from '@/utils/unlock-bind-refused'
import {
    CLAIM_LEASE_MS,
    isAbandonedClaim,
    keptSendKey,
    keptSendKeys,
    leftDevice,
    parsePendingChargeSend,
    pendingChargeSendKey,
    readPendingChargeSend,
    readPendingChargeSendRaw,
    subscribePendingChargeSend,
    thisTab,
    writePendingChargeSend,
    type PendingChargeSend,
    type SendOrderRead,
} from '../utils/pending-charge-send'
import { decideRecovery, RECOVERY_INTERVAL_MS } from '../utils/decide-recovery'

/**
 * - `completed`: the order is paid; the success screen shows.
 * - `sent`: the money left the wallet and the order is not booked yet; the
 *   confirming screen shows, Pay stays off, and the next visit reads the
 *   order again (and books the hash, where the flow books it). Past the wait
 *   window of a `newOrderPerSend` flow, Pay comes back for a new order.
 * - `not-sent`: proven that nothing moved; Pay is offered again.
 * - `returned`: the money moved, the order closed and the money is back; Pay is offered again.
 * - `in-flight`: a send may still land; the confirming screen shows and Pay stays off.
 * - `unconfirmed`: past the wait window with no proof either way; Pay is
 *   offered again with the "could not be confirmed" error.
 * - `cancelled`: the screen was left; the next visit resumes.
 */
export type PendingSendOutcome =
    | 'completed'
    | 'sent'
    | 'not-sent'
    | 'returned'
    | 'in-flight'
    | 'unconfirmed'
    | 'cancelled'

/** The outcomes that offer Pay again, and what the screen says with it. */
const PAY_AGAIN_MESSAGES = {
    'not-sent': 'errors.paymentNotSent',
    returned: 'errors.paymentReturned',
    unconfirmed: 'errors.externalPaymentNotConfirmed',
} as const

const RECOVERY_WINDOW_MS = 60_000

// Per page load, shared by every screen of a flow: an intent with a send
// running here is not resumed, and one recovery runs per intent. Each entry
// carries its attempt/run token so a stale cleanup can never delete a newer
// attempt's latch for the same key.
const sending = new Map<string, symbol>()
const recovering = new Map<string, symbol>()
// claimed by a screen of this page and not begun yet
const claiming = new Map<string, symbol>()

// Notifies any mounted hook viewing `key` when a module-level latch clears, so
// a screen that skipped resume while an older send/recovery was still unwinding
// (e.g. A -> B -> A, A -> null -> A, or unmount -> remount) resumes immediately
// instead of staying wedged on `isPending = true`.
const latchVersions = new Map<string, number>()
const latchListeners = new Map<string, Set<() => void>>()

function notifyLatchChange(key: string): void {
    latchVersions.set(key, (latchVersions.get(key) ?? 0) + 1)
    latchListeners.get(key)?.forEach((fn) => fn())
}

function subscribeLatch(key: string | null, listener: () => void): () => void {
    if (!key) return () => {}
    let listeners = latchListeners.get(key)
    if (!listeners) {
        listeners = new Set()
        latchListeners.set(key, listeners)
    }
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
        if (listeners.size === 0) latchListeners.delete(key)
    }
}

function readLatchVersion(key: string | null): number {
    return key ? (latchVersions.get(key) ?? 0) : 0
}

interface PendingChargeSendOptions {
    /**
     * What one payment is for, such as `direct-send:<recipient address>`. Null until known. Where a charge can be
     * replaced by another one, the caller keeps the replacement unpaid while this marker stands (`useAccountOrder`).
     */
    intent: string | null
    /** The user's smart account: the sender of every op the payment signed. */
    walletAddress: Address | undefined
    /** Reads the order the send pays from its owner. The flow keeps what it shows of it. */
    readOrder: (send: PendingChargeSend) => Promise<SendOrderRead>
    /**
     * Books a hash the recovery found on an `unbooked` order, and may resolve
     * with what puts the booking on the screen (called only while it is open).
     * Without it, the order's owner books the money that left the wallet, and
     * the recovery reads the order until it does.
     */
    recordPayment?: (send: PendingChargeSend, txHash: Hash) => Promise<(() => void) | void>
    /** The flow shows a screen that can start a payment: a pending send resumes its recovery there. */
    canResume: boolean
    /**
     * Every tap opens a new order (a send link: a new deposit). Past the wait
     * window a known transfer that never booked shows as sent and ends the
     * hold, so the payer can start a new order; without this, one stuck link
     * would block every later link. The transfer is kept (keptSendKey), and
     * each later visit tries to book it again.
     */
    newOrderPerSend?: boolean
    setIsSuccess?: (success: boolean) => void
    /** The transfer the money moved in, once the recovery knows it. */
    setTxHash?: (txHash: Hash) => void
    setIsPaymentStatusUnknown?: (unknown: boolean) => void
    setCurrentView: (view: 'INITIAL' | 'STATUS') => void
    setError: (error: { showError: boolean; errorMessage: string; outcome: keyof typeof PAY_AGAIN_MESSAGES }) => void
}

/**
 * The double-send guard of every wallet payment that pays an order (direct
 * send, request pay, pot contribution, crypto, Bridge and Manteca withdraw),
 * the Fixed variant of verification/tla/ChargeSendFlow.tla:
 *
 * 0. `claim` latches the tap before the first await, so a second tap in the
 *    same tick starts nothing; `release` lets it go once the attempt ended.
 * 1. `begin` saves a pending marker before anything is signed; `onBroadcast`
 *    adds each send before it leaves this device, and throws (nothing goes
 *    out) when this attempt's marker is gone or another tab's; `markSent`
 *    adds the hash. When local storage refuses the marker, it lives in page
 *    memory: the guard holds on this page and the payment goes on.
 * 2. A failure after the send left this device (`mayHaveSent`) goes to
 *    `recover`, never back to the amount screen.
 * 3. `recover` reads the order and the chain until the send is final; each
 *    round's decision is `decideRecovery`, named after the model's actions. Pay
 *    comes back when it is proven that nothing moved or that the money is
 *    back; a failed read proves nothing. The marker goes then, once the order
 *    is booked, or, past the wait window with no proof and no known transfer,
 *    with the "could not be confirmed" error. A known transfer that did not
 *    come back keeps the marker at any age.
 * 4. While a marker exists, `isPending` keeps Pay off, and a reload resumes
 *    the recovery. Another tab's unsent claim keeps it off for its lease only.
 */
export function usePendingChargeSend({
    intent,
    walletAddress,
    readOrder,
    recordPayment,
    canResume,
    newOrderPerSend = false,
    setIsSuccess,
    setTxHash,
    setIsPaymentStatusUnknown,
    setCurrentView,
    setError,
}: PendingChargeSendOptions) {
    const t = useTranslations('payment')
    const { user } = useAuth()
    const userId = user?.user?.userId
    const key = userId && intent ? pendingChargeSendKey(userId, intent) : null
    const raw = useSyncExternalStore(
        subscribePendingChargeSend,
        () => (key ? readPendingChargeSendRaw(key) : null),
        () => null
    )
    const subscribeKeyLatch = useCallback((onChange: () => void) => subscribeLatch(key, onChange), [key])
    const latchVersion = useSyncExternalStore(
        subscribeKeyLatch,
        () => readLatchVersion(key),
        () => 0
    )
    const [recoveringEpoch, setRecoveringEpoch] = useState<number | null>(null)
    // `unknownFlagEpoch` tracks which mounted intent epoch currently owns
    // `isPaymentStatusUnknown = true` (both mid-recovery and after a terminal
    // `sent` / `in-flight` outcome), so switching intents on a mounted screen
    // always clears the old intent's flag before the new intent resumes.
    // `inFlightUnknownFlag` is true only while recovery is still in flight, so
    // unmounting mid-recovery resets context state while unmounting after a
    // finished `sent` / `in-flight` transition preserves it for the status view.
    const unknownFlagEpoch = useRef<number | null>(null)
    const inFlightUnknownFlag = useRef(false)
    const setIsPaymentStatusUnknownRef = useRef(setIsPaymentStatusUnknown)
    setIsPaymentStatusUnknownRef.current = setIsPaymentStatusUnknown

    const hasLeftScreen = useRef(false)
    useEffect(() => {
        hasLeftScreen.current = false
        return () => {
            hasLeftScreen.current = true
            if (inFlightUnknownFlag.current) {
                inFlightUnknownFlag.current = false
                unknownFlagEpoch.current = null
                setIsPaymentStatusUnknownRef.current?.(false)
            }
        }
    }, [])

    // Rendered state lags a tap: two taps in one tick both see Pay on. The
    // claim also writes a marker before the first await, so another tab's Pay
    // goes off while this tab creates the order; `begin` fills it in.
    // Scoped per key so a captured callback from an earlier intent on a mounted
    // screen can never clear or overwrite a newer intent's claim, post-send
    // signal, or active chargeId.
    const slotKey = key ?? ''
    const claimedKeys = useRef(new Set<string>())
    const postSendKeys = useRef(new Set<string>())
    const attemptChargeIds = useRef(new Map<string, string>())
    const attemptTokens = useRef(new Map<string, symbol>())
    const readOrderRef = useRef(readOrder)
    readOrderRef.current = readOrder
    const recordPaymentRef = useRef(recordPayment)
    recordPaymentRef.current = recordPayment
    const claim = useCallback(() => {
        if (claimedKeys.current.has(slotKey)) return false
        if (key && (claiming.has(key) || sending.has(key) || recovering.has(key))) return false
        // Refuses exactly when `isPending` keeps Pay off (the model's CanTap):
        // an abandoned claim, another tab's past its lease, counts as cleared
        // (LeaseExpire) and is overwritten below. The resume effect drops it
        // only once per screen, so Pay came back and did nothing.
        const held = key ? readPendingChargeSend(key) : null
        if (held && !isAbandonedClaim(held)) return false
        const token = Symbol('attempt')
        claimedKeys.current.add(slotKey)
        postSendKeys.current.delete(slotKey)
        attemptTokens.current.set(slotKey, token)
        if (key) {
            claiming.set(key, token)
            writePendingChargeSend(key, {
                chargeId: '',
                owner: thisTab(),
                startedAt: Date.now(),
                userOps: [],
                backendBroadcast: false,
            })
        }
        return true
    }, [key, slotKey])
    const release = useCallback(() => {
        const token = attemptTokens.current.get(slotKey)
        const ownedClaim = claimedKeys.current.has(slotKey) && token !== undefined
        if (ownedClaim && key && claiming.get(key) === token) {
            claiming.delete(key)
            notifyLatchChange(key)
        }
        claimedKeys.current.delete(slotKey)
        attemptTokens.current.delete(slotKey)
        // an attempt that ended before `begin` leaves its claim behind
        if (ownedClaim && key) {
            const send = readPendingChargeSend(key)
            if (send && !send.chargeId && send.owner === thisTab()) writePendingChargeSend(key, null)
        }
    }, [key, slotKey])

    const update = useCallback(
        (change: (send: PendingChargeSend) => PendingChargeSend) => {
            const send = key ? readPendingChargeSend(key) : null
            if (key && send) writePendingChargeSend(key, change(send))
        },
        [key]
    )

    // A marker left by a reload or an earlier visit resumes once; an attempt
    // started on this screen never does, so a recovery that ran out of time
    // waits for the next visit instead of starting over here. Changing intents
    // on a mounted screen resets the latch for the new key.
    const hasResumed = useRef(false)
    const keyEpoch = useRef(0)
    const prevKey = useRef<string | null>(key)
    if (prevKey.current !== key) {
        prevKey.current = key
        keyEpoch.current += 1
        hasResumed.current = false
    }
    const isRecovering = recoveringEpoch !== null && recoveringEpoch === keyEpoch.current

    const begin = useCallback(
        (chargeId: string, intentId?: string, paidUsdAtSend?: number) => {
            if (!key) {
                if (paidUsdAtSend !== undefined) throw new Error('Cannot track the unlock payment')
                return
            }
            // If this tab's claim lease expired while creating the order and
            // another tab claimed the intent, never overwrite the other tab's
            // live marker (verification/tla/ChargeSendFlow.tla).
            const held = readPendingChargeSend(key)
            if (held && held.owner !== undefined && held.owner !== thisTab() && !isAbandonedClaim(held)) {
                throw new Error('This payment is already in progress in another tab')
            }
            if (prevKey.current === key) hasResumed.current = true
            postSendKeys.current.delete(key)
            attemptChargeIds.current.set(key, chargeId)
            const token = attemptTokens.current.get(key) ?? Symbol('attempt')
            attemptTokens.current.set(key, token)
            claiming.delete(key)
            sending.set(key, token)
            writePendingChargeSend(key, {
                chargeId,
                ...(intentId ? { intentId } : {}),
                paidUsdAtSend,
                owner: thisTab(),
                startedAt: Date.now(),
                userOps: [],
                backendBroadcast: false,
            })
        },
        [key]
    )

    // Runs before the send leaves this device: a throw here stops it. Another
    // tab drops this attempt's marker once its lease ran out, and may then
    // claim its own: a send without its marker would go unguarded.
    const onBroadcast = useCallback(
        (broadcast: SpendBroadcast) => {
            if (!key) return
            const held = readPendingChargeSend(key)
            if (!held || held.owner !== thisTab() || held.chargeId !== attemptChargeIds.current.get(key)) {
                throw new Error('This payment is no longer held on this device')
            }
            if (broadcast.via === 'wallet' && broadcast.userOp?.unlock) {
                const saved = writePendingChargeSend(key, { ...held, userOps: [...held.userOps, broadcast.userOp] })
                if (!saved) {
                    writePendingChargeSend(key, held)
                    throw new Error('Cannot save the signed unlock payment')
                }
                return
            }
            update((send) => {
                if (broadcast.via === 'backend') return { ...send, backendBroadcast: true }
                if (!broadcast.userOp) return { ...send, untrackedBroadcast: true }
                return { ...send, userOps: [...send.userOps, broadcast.userOp] }
            })
        },
        [key, update]
    )

    // The money already left: a refused write keeps the marker on this page.
    const markSent = useCallback(
        (txHash: Hash) => {
            postSendKeys.current.add(slotKey)
            update((send) => ({ ...send, txHash }))
        },
        [slotKey, update]
    )

    /**
     * Record that the broadcast step resolved (e.g. returned a userOpHash fallback
     * without a mined txHash yet), so a subsequent recordPayment/confirmDeposit
     * failure still routes to recovery instead of wiping the double-send guard.
     */
    const markPostSend = useCallback(() => {
        postSendKeys.current.add(slotKey)
        update((send) =>
            send.paidUsdAtSend !== undefined && !leftDevice(send) ? { ...send, untrackedBroadcast: true } : send
        )
    }, [slotKey, update])

    const clear = useCallback(() => {
        const token = attemptTokens.current.get(slotKey)
        claimedKeys.current.delete(slotKey)
        postSendKeys.current.delete(slotKey)
        attemptChargeIds.current.delete(slotKey)
        attemptTokens.current.delete(slotKey)
        if (!key) return
        let freed = false
        if (token !== undefined && claiming.get(key) === token) {
            claiming.delete(key)
            freed = true
        }
        if (token !== undefined && sending.get(key) === token) {
            sending.delete(key)
            freed = true
        }
        if (freed) notifyLatchChange(key)
        // Never wipe a live marker owned by a newer in-tab attempt when this
        // call holds no attempt token (e.g. a duplicate clear()).
        if (token === undefined && (claiming.has(key) || sending.has(key))) return
        // another tab's claim may have replaced this attempt's marker
        const send = readPendingChargeSend(key)
        if (send && send.owner !== undefined && send.owner !== thisTab()) return
        writePendingChargeSend(key, null)
    }, [key, slotKey])

    /** The failure came after the send left this device: the money may have moved. */
    const mayHaveSent = useCallback(
        (error: unknown) => {
            const send = key ? readPendingChargeSend(key) : null
            if (postSendKeys.current.has(slotKey) || send?.txHash) return true
            if (spendMayHaveBroadcast(error)) {
                // No saved operation is not evidence of a failed send. Keep the uncertainty across reloads.
                if (send?.paidUsdAtSend !== undefined && !leftDevice(send)) markPostSend()
                return true
            }
            // An untagged error after the broadcast callback is not proof that a device hold is safe to release.
            return (
                send?.paidUsdAtSend !== undefined &&
                leftDevice(send) &&
                !isUserOpRevertedError(error) &&
                !isDefinitiveSendRefusal(error)
            )
        },
        [key, slotKey, markPostSend]
    )

    // `markerKey` is the intent's key, or one of its kept sends (keptSendKey).
    const recoverFrom = useCallback(
        async (markerKey: string | null): Promise<PendingSendOutcome> => {
            // A booked order, proof that nothing moved or that the money is
            // back, or the end of the wait window with no known transfer ends
            // the guard. `sent` keeps it: the order may still book it, and Pay
            // again could send it twice.
            const finish = (
                outcome: Exclude<PendingSendOutcome, 'cancelled'>,
                txHash?: Hash,
                ends = outcome === 'completed' ||
                    outcome === 'not-sent' ||
                    outcome === 'returned' ||
                    outcome === 'unconfirmed'
            ) => {
                inFlightUnknownFlag.current = false
                const keepsUnknown = outcome === 'sent' || outcome === 'in-flight'
                unknownFlagEpoch.current = keepsUnknown ? keyEpoch.current : null
                if (markerKey && ends) writePendingChargeSend(markerKey, null)
                if (ends) postSendKeys.current.delete(slotKey)
                if (outcome === 'not-sent' || outcome === 'returned' || outcome === 'unconfirmed') {
                    setIsPaymentStatusUnknown?.(false)
                    setError({ showError: true, errorMessage: t(PAY_AGAIN_MESSAGES[outcome]), outcome })
                    setCurrentView('INITIAL')
                } else {
                    if (txHash) setTxHash?.(txHash)
                    setIsPaymentStatusUnknown?.(outcome !== 'completed')
                    setIsSuccess?.(outcome === 'completed')
                    setCurrentView('STATUS')
                }
                return outcome
            }
            // A captured recovery invoked after the screen left or switched to
            // another intent must leave the old marker intact for a later visit
            // and never touch the new intent's UI, while still releasing this
            // attempt's own in-memory send/claim token so a revisit can resume.
            if (hasLeftScreen.current || prevKey.current !== key) {
                if (key) {
                    const ownerToken = attemptTokens.current.get(key)
                    if (ownerToken !== undefined) {
                        let freed = false
                        if (sending.get(key) === ownerToken) {
                            sending.delete(key)
                            freed = true
                        }
                        if (claiming.get(key) === ownerToken) {
                            claiming.delete(key)
                            freed = true
                        }
                        if (attemptTokens.current.get(key) === ownerToken) {
                            attemptTokens.current.delete(key)
                            claimedKeys.current.delete(key)
                        }
                        if (freed) notifyLatchChange(key)
                    }
                }
                return 'cancelled'
            }
            // Without a marker nothing can be looked up: the safe answer is the
            // confirming screen, never Pay again.
            if (!key || !markerKey) return finish('in-flight')
            if (recovering.has(key)) return 'in-flight'
            const startEpoch = keyEpoch.current
            const runToken = Symbol('recover')
            const ownerToken = attemptTokens.current.get(key)
            const isStale = () => hasLeftScreen.current || keyEpoch.current !== startEpoch
            recovering.set(key, runToken)
            setRecoveringEpoch(startEpoch)
            setIsSuccess?.(false)
            inFlightUnknownFlag.current = true
            unknownFlagEpoch.current = startEpoch
            setIsPaymentStatusUnknown?.(true)
            try {
                const deadline = Date.now() + RECOVERY_WINDOW_MS
                let recordTried = false
                let resumed = false
                for (;;) {
                    let send = readPendingChargeSend(markerKey)
                    if (!send) return finish('in-flight')
                    // A checkout requires proof even when the marker has no settlement baseline.
                    if (
                        send.paidUsdAtSend === undefined &&
                        (intent === `kyc-gate:${send.chargeId}` || intent === `bank-account:${send.chargeId}`)
                    )
                        send = { ...send, paidUsdAtSend: 0 }
                    const order = await readOrderRef.current(send).catch(() => null)
                    if (isStale()) return 'cancelled'
                    order?.show?.()
                    const read = {
                        send,
                        order,
                        canRecord: !!recordPaymentRef.current,
                        recordTried,
                        newOrderPerSend,
                        deadline,
                    }
                    let next = decideRecovery({ ...read, now: Date.now() })
                    if (next.action === 'ReadUserOps') {
                        const outcomes = await Promise.all(
                            send.userOps.map((op) => (walletAddress ? readUserOpOutcome(op, walletAddress) : 'unknown'))
                        )
                        if (isStale()) return 'cancelled'
                        const op = send.userOps[0]
                        if (!resumed && walletAddress && op?.unlock && outcomes[0] === 'not-found') {
                            resumed = true
                            // A dropped answer may hide either a bind or a broadcast. Retry only this signed op.
                            const refused = await resumeUnlockOperation(send.chargeId, op, walletAddress).then(
                                () => false,
                                (e) => e instanceof UnlockBindRefusedError
                            )
                            if (isStale()) return 'cancelled'
                            if (refused) {
                                // The API lets go of an operation it kept only once that is mined. So without a
                                // receipt now, it never kept this one, and nothing sent it.
                                outcomes[0] = await readUserOpOutcome(op, walletAddress)
                                if (isStale()) return 'cancelled'
                                if (outcomes[0] === 'not-found') return finish('not-sent')
                            }
                        }
                        next = decideRecovery({ ...read, outcomes, now: Date.now() })
                    }
                    if (next.foundTxHash) {
                        send = { ...send, txHash: next.foundTxHash }
                        writePendingChargeSend(markerKey, send)
                    }
                    switch (next.action) {
                        case 'Recover':
                        case 'RecoverTimeout':
                            return finish(next.outcome, next.txHash)
                        case 'ReleaseWarned':
                            return finish('unconfirmed')
                        case 'ReleaseSent':
                            // Pay comes back for a new order; this transfer is kept,
                            // so a later visit can still book it.
                            if (markerKey === key) {
                                writePendingChargeSend(keptSendKey(key, send.chargeId), send)
                                writePendingChargeSend(key, null)
                            }
                            return finish('sent', next.txHash, false)
                        case 'RecoverRecord': {
                            recordTried = true
                            // decideRecovery books only when the flow passed recordPayment
                            const recorded = await recordPaymentRef.current!(send, next.txHash).then(
                                (show) => ({ show }),
                                () => null
                            )
                            if (isStale()) return 'cancelled'
                            if (recorded) {
                                recorded.show?.()
                                // An accepted unlock hash still needs its own successful payment entry.
                                if (send.paidUsdAtSend !== undefined) continue
                                return finish('completed', next.txHash)
                            }
                            continue
                        }
                        case 'ReadOrder':
                            continue
                        case 'Wait':
                            await new Promise((resolve) => setTimeout(resolve, RECOVERY_INTERVAL_MS))
                            if (isStale()) return 'cancelled'
                            continue
                    }
                }
            } finally {
                let freed = false
                if (recovering.get(key) === runToken) {
                    recovering.delete(key)
                    freed = true
                }
                if (ownerToken !== undefined) {
                    if (sending.get(key) === ownerToken) {
                        sending.delete(key)
                        freed = true
                    }
                    if (claiming.get(key) === ownerToken) {
                        claiming.delete(key)
                        freed = true
                    }
                    if (attemptTokens.current.get(key) === ownerToken) {
                        attemptTokens.current.delete(key)
                        claimedKeys.current.delete(key)
                    }
                }
                if (freed) notifyLatchChange(key)
                setRecoveringEpoch((cur) => (cur === startEpoch ? null : cur))
            }
        },
        [
            key,
            slotKey,
            intent,
            walletAddress,
            newOrderPerSend,
            setIsSuccess,
            setTxHash,
            setIsPaymentStatusUnknown,
            setCurrentView,
            setError,
            t,
        ]
    )
    const recover = useCallback(() => recoverFrom(key), [recoverFrom, key])

    // Another tab's unsent claim ends with its lease, also while this screen stays open.
    const [leaseEnded, setLeaseEnded] = useState(0)
    useEffect(() => {
        const send = parsePendingChargeSend(raw)
        if (!send || leftDevice(send) || isAbandonedClaim(send)) return
        const timer = setTimeout(
            () => setLeaseEnded(Date.now()),
            Math.max(0, send.startedAt + CLAIM_LEASE_MS - Date.now()) + 1
        )
        return () => clearTimeout(timer)
    }, [raw, leaseEnded])

    // Clear a dangling `isPaymentStatusUnknown(true)` set by an earlier intent
    // (either mid-recovery or after a terminal `sent` / `in-flight` outcome)
    // before the resume effect below can start a new recovery.
    useEffect(() => {
        if (unknownFlagEpoch.current !== null && unknownFlagEpoch.current !== keyEpoch.current) {
            inFlightUnknownFlag.current = false
            unknownFlagEpoch.current = null
            setIsPaymentStatusUnknown?.(false)
        }
    }, [key, setIsPaymentStatusUnknown])

    useEffect(() => {
        if (!canResume || !key || hasResumed.current || claiming.has(key) || sending.has(key) || recovering.has(key)) {
            return
        }
        const send = readPendingChargeSend(key)
        if (!send) {
            // the kept transfers of a send link: book each again, holding
            // nothing. One that still fails does not stop the next; one that
            // books shows its link, and the rest wait for the next visit.
            const kept = newOrderPerSend ? keptSendKeys(key) : []
            if (kept.length === 0 || !walletAddress) return
            hasResumed.current = true
            void (async () => {
                for (const keptKey of kept) {
                    if ((await recoverFrom(keptKey)) !== 'sent') return
                }
            })()
            return
        }
        // Nothing left the device yet: this tab's marker from before a reload
        // goes; another tab's live attempt keeps Pay off until it ends.
        if (isAbandonedClaim(send)) {
            writePendingChargeSend(key, null)
            return
        }
        // another tab's attempt that has sent nothing: nothing to look up yet
        if (!leftDevice(send)) return
        // the chain reads need the sender, which loads after a reload
        if (send.userOps.length > 0 && !walletAddress) return
        hasResumed.current = true
        void recover()
    }, [canResume, key, walletAddress, newOrderPerSend, recover, recoverFrom, leaseEnded, latchVersion])

    const marker = useMemo(() => parsePendingChargeSend(raw), [raw])
    const isLocal = !!key && (claiming.has(key) || sending.has(key) || recovering.has(key))
    const isPending = marker !== null && (isLocal || !isAbandonedClaim(marker))

    // Observational only (does not affect ChargeSendFlow.tla transitions): keep proactive stuck helpers
    // off-screen while any send/withdraw charge is in flight or recovering.
    useEffect(() => {
        const busy = isPending || isRecovering
        setStuckFlowBusy(busy, 'pending-charge-send')
        return () => setStuckFlowBusy(false, 'pending-charge-send')
    }, [isPending, isRecovering])
    return useMemo(
        () => ({
            isPending,
            marker,
            isRecovering,
            claim,
            release,
            begin,
            onBroadcast,
            markSent,
            markPostSend,
            clear,
            mayHaveSent,
            recover,
        }),
        [
            isPending,
            marker,
            isRecovering,
            claim,
            release,
            begin,
            onBroadcast,
            markSent,
            markPostSend,
            clear,
            mayHaveSent,
            recover,
        ]
    )
}
