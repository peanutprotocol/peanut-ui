import type { Hash } from 'viem'
import type { BroadcastUserOp } from '@/hooks/wallet/spendBroadcast'
import type { TRequestChargeResponse } from '@/services/services.types'
import { storedKeysWithPrefix } from '@/utils/safe-storage'

/**
 * A payment this device started and may have sent. While one exists for an
 * intent, Pay stays off and a reload resumes the recovery, so a lost answer
 * can never turn into a second transfer
 * (verification/tla/ChargeSendFlow.tla, the Fixed variant).
 *
 * Local storage, per user and intent, so it survives the app being killed and
 * sign-out. Unlocks also keep the signed operation to resume a lost bind. No key names a bank account, Pix key or
 * anything derived from one ({@link mantecaWithdrawIntent}).
 */
export interface PendingChargeSend {
    /**
     * The order the send pays: a charge id, or the provider's transfer or
     * preparation id. Empty while the tap is claimed and the order is not created yet.
     */
    chargeId: string
    /** The ledger intent of that order, or the account or corridor the charge pays for. */
    intentId?: string
    /** Present for company charges, including a zero baseline. These holds never expire by age. */
    paidUsdAtSend?: number
    /** The tab that wrote it ({@link thisTab}); absent on markers written before tabs were told apart. */
    owner?: string
    /** When the send began (ms). */
    startedAt: number
    /** Every user op this device signed for the charge, saved before it went to the bundler. */
    userOps: BroadcastUserOp[]
    /** The backend was asked to broadcast the send (card balance). */
    backendBroadcast: boolean
    /** A user op was handed to the bundler but its hash could not be computed. */
    untrackedBroadcast?: boolean
    /** The hash the send resolved with: the money left the wallet. */
    txHash?: Hash
}

/**
 * Where the order a send pays stands, as its owner (the charge, the provider
 * transfer) reports it:
 * - `completed`: the payment is booked.
 * - `unbooked`: open, with no payment recorded: recovery records the hash it found.
 * - `settling`: open, and its owner is still working on it: recovery waits.
 * - `closed`: failed or cancelled: it can book nothing.
 * - `returned`: closed, and the money its transfer moved is back in the balance.
 */
export type SendOrderState = 'completed' | 'unbooked' | 'settling' | 'closed' | 'returned'
export interface SendOrderRead {
    state: SendOrderState
    /** The transfer the owner holds for this order, when it knows one. */
    txHash?: Hash
    /** Puts what was read on the screen; the recovery calls it only while the screen is still open. */
    show?: () => void
}

export function chargeOrderState(status: string | null | undefined): SendOrderState {
    if (status === 'COMPLETED') return 'completed'
    if (status === 'PENDING') return 'unbooked'
    if (status === 'FAILED' || status === 'CANCELLED') return 'closed'
    return 'settling'
}

// A different payment can complete the charge while this transfer still needs booking.
export function unlockOrderState(
    charge: TRequestChargeResponse,
    txHash: string | undefined,
    recordedHash?: string
): SendOrderState {
    if (!txHash) return 'unbooked'
    const matched = charge.payments?.find((pay) => pay.payerTransactionHash?.toLowerCase() === txHash.toLowerCase())
    if (matched?.status === 'SUCCESSFUL') return 'completed'
    if (matched?.status === 'PENDING' || recordedHash === txHash) return 'settling'
    return 'unbooked'
}

const PREFIX = 'peanut:pendingChargeSend:'
/**
 * How long a hold may last without proof. Past it, recovery that proves
 * neither a booked charge nor that nothing moved, and knows no transfer, drops
 * the marker and offers Pay again with the "could not be confirmed" error
 * (`unconfirmed`, the ReleaseWarned action in the model). Nothing else bounds
 * an op that is still valid or a card-balance send whose charge stays open.
 * A known transfer (a hash) is never released by age: the money moved, so the
 * hold stays until it is back, and the confirming screen sends the payer to support.
 */
const WAIT_WINDOW_MS = 24 * 60 * 60 * 1000
export const isPastWaitWindow = (send: PendingChargeSend, now: number) => now - send.startedAt > WAIT_WINDOW_MS
const listeners = new Set<() => void>()
// A marker local storage refused (full, blocked, private mode) is kept here
// and read first: the guard holds for the life of this page, and the payment
// goes on as it would without the guard.
const memory = new Map<string, string>()

export const pendingChargeSendKey = (userId: string, intent: string) => `${PREFIX}${userId}:${intent}`

/**
 * A known transfer released from its intent's hold past the wait window (a
 * send link, where each tap opens a new order): it holds no Pay, and it is
 * kept so a later visit can still book it.
 */
export const keptSendKey = (key: string, chargeId: string) => `${key}:kept:${chargeId}`

/** The kept sends of an intent's key, in storage or in page memory only. */
export function keptSendKeys(key: string): string[] {
    const prefix = `${key}:kept:`
    return [
        ...new Set([
            ...storedKeysWithPrefix(prefix),
            ...[...memory.keys()].filter((stored) => stored.startsWith(prefix)),
        ]),
    ].sort()
}

const MANTECA_WITHDRAW = 'withdraw-manteca:'
const MANTECA_WITHDRAW_ACCOUNT = `${MANTECA_WITHDRAW}account:`
const MANTECA_WITHDRAW_NEW = `${MANTECA_WITHDRAW}new`

/**
 * A Manteca withdrawal's intent. The destination (a CBU, alias or Pix key) is
 * personal data, and even a hash of a Pix key gives it back (a CPF has about
 * 10^9 values), so the key names the saved account by its id, and a
 * destination the user has not saved by nothing (`new`). One bank account can
 * be reached under several intents (typed again, by alias, saved by the
 * backend with the withdrawal), so one Manteca hold holds every Manteca
 * withdrawal of the user ({@link heldMantecaWithdrawIntent}).
 */
export const mantecaWithdrawIntent = (savedAccountId: string | null) =>
    savedAccountId ? `${MANTECA_WITHDRAW_ACCOUNT}${savedAccountId}` : MANTECA_WITHDRAW_NEW

/** The saved account a Manteca intent names; null for `new`. */
export const mantecaWithdrawAccountId = (intent: string) =>
    intent.startsWith(MANTECA_WITHDRAW_ACCOUNT) ? intent.slice(MANTECA_WITHDRAW_ACCOUNT.length) : null

const isCurrentMantecaIntent = (intent: string) =>
    intent === MANTECA_WITHDRAW_NEW || intent.startsWith(MANTECA_WITHDRAW_ACCOUNT)

/** This user's Manteca intents that have a marker, in storage or in page memory only. */
function mantecaIntentsWithMarker(userId: string): string[] {
    const userPrefix = pendingChargeSendKey(userId, '')
    const prefix = pendingChargeSendKey(userId, MANTECA_WITHDRAW)
    const keys = new Set([
        ...storedKeysWithPrefix(prefix),
        ...[...memory.keys()].filter((key) => key.startsWith(prefix)),
    ])
    return [...keys].map((key) => key.slice(userPrefix.length)).sort()
}

/** A bank payment can leave the wallet before it appears in the accounts read. */
export function pendingAccountCharge(userId: string, target: string): string | undefined {
    const prefix = pendingChargeSendKey(userId, 'bank-account:')
    let latest: PendingChargeSend | undefined
    for (const key of [...storedKeysWithPrefix(prefix), ...memory.keys()]) {
        if (!key.startsWith(prefix)) continue
        const send = readPendingChargeSend(key)
        if (send?.intentId === target && leftDevice(send) && (!latest || send.startedAt > latest.startedAt))
            latest = send
    }
    return latest?.chargeId
}

/** The intent of this user's Manteca hold, if one exists. */
export function heldMantecaWithdrawIntent(userId: string | undefined | null): string | null {
    if (!userId) return null
    return (
        mantecaIntentsWithMarker(userId).find(
            (intent) =>
                isCurrentMantecaIntent(intent) &&
                readPendingChargeSendRaw(pendingChargeSendKey(userId, intent)) !== null
        ) ?? null
    )
}

/**
 * Removes this user's Manteca markers in an older key format: the raw CBU or
 * Pix key, or a hash of it. Only branch builds wrote them. Runs at sign-out and
 * when the withdraw flow opens.
 */
export function forgetLegacyMantecaWithdrawMarkers(userId: string | undefined | null) {
    if (!userId) return
    mantecaIntentsWithMarker(userId)
        .filter((intent) => !isCurrentMantecaIntent(intent))
        .forEach((intent) => writePendingChargeSend(pendingChargeSendKey(userId, intent), null))
}

const TAB_KEY = 'peanut:pendingChargeSend:tab'
let tab: string | undefined
/** This tab's id. Session storage keeps it across a reload, and another tab has its own. */
export function thisTab(): string {
    if (tab) return tab
    try {
        tab = window.sessionStorage.getItem(TAB_KEY) ?? undefined
    } catch {
        // without session storage, a reload looks like another tab: its marker waits out the lease
    }
    if (!tab) {
        // only compared, never parsed. Not Math.random: the code scan follows it into the payment code
        tab = `${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(2)).join('')}`
        try {
            window.sessionStorage.setItem(TAB_KEY, tab)
        } catch {}
    }
    return tab
}

/**
 * Another tab's attempt that has sent nothing yet keeps Pay off this long at
 * most: past it, that tab was closed before its send left the device.
 */
export const CLAIM_LEASE_MS = 15 * 60 * 1000

/**
 * A marker that sent nothing and may be dropped: this tab wrote it before a
 * reload, or another tab's lease ran out. Another tab's live attempt is never
 * dropped, so its Pay tap keeps this tab's Pay off.
 */
export const isAbandonedClaim = (send: PendingChargeSend) =>
    !leftDevice(send) &&
    (send.owner === undefined || send.owner === thisTab() || Date.now() - send.startedAt > CLAIM_LEASE_MS)

/** True once anything left this device: before that, a reload cannot have sent money. */
export const leftDevice = (send: PendingChargeSend) =>
    send.userOps.length > 0 || send.backendBroadcast || !!send.untrackedBroadcast || !!send.txHash

export function readPendingChargeSendRaw(key: string): string | null {
    const kept = memory.get(key)
    if (kept !== undefined) return kept
    try {
        return window.localStorage.getItem(key)
    } catch {
        return null
    }
}

export function parsePendingChargeSend(raw: string | null): PendingChargeSend | null {
    if (!raw) return null
    try {
        const send = JSON.parse(raw) as PendingChargeSend
        return typeof send?.chargeId === 'string' && typeof send.startedAt === 'number' && Array.isArray(send.userOps)
            ? send
            : null
    } catch {
        return null
    }
}

export const readPendingChargeSend = (key: string) => parsePendingChargeSend(readPendingChargeSendRaw(key))

/**
 * When local storage refuses the write, the marker lives in this page only.
 * A marker that could not be removed stays in storage, so the guard fails
 * closed.
 */
export function writePendingChargeSend(key: string, send: PendingChargeSend | null) {
    const raw = send ? JSON.stringify(send) : null
    let persisted = true
    try {
        if (raw) window.localStorage.setItem(key, raw)
        else window.localStorage.removeItem(key)
    } catch {
        persisted = false
    }
    if (raw && !persisted) memory.set(key, raw)
    else memory.delete(key)
    listeners.forEach((listener) => listener())
    return persisted
}

/** Also hears other tabs: a send started in one keeps Pay off in the others. */
export function subscribePendingChargeSend(listener: () => void) {
    listeners.add(listener)
    window.addEventListener('storage', listener)
    return () => {
        listeners.delete(listener)
        window.removeEventListener('storage', listener)
    }
}
