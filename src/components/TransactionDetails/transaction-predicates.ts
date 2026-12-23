/**
 * Receipt-side type predicates. Centralises every kind/provider check so
 * adding a flow is one line in one place rather than a grep-and-edit
 * across the receipt.
 *
 * Predicates take `TransactionDetails` (the drawer view model) — not raw
 * `HistoryEntry` — because some require fields that only exist after the
 * transformer runs (e.g. `extraDataForDrawer.cardPayment`).
 */

import { isCryptoAddress, isUuid } from '@/utils/general.utils'
import { declineReasonCode } from '@/utils/cardDeclineReason'
import { type TransactionDetails } from './transactionTransformer'
import type { TransactionDirection } from './transaction-types'
import type { IntentKind } from './strategies/registry'

function kindOf(transaction: TransactionDetails): string | undefined {
    return transaction.extraDataForDrawer?.kind
}

function isKind(transaction: TransactionDetails, kind: IntentKind): boolean {
    return kindOf(transaction) === kind
}

export function isQRPayment(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'QR_PAY')
}

/**
 * Money paid out by Pix, through any provider: a withdrawal, a send to a key or a QR payment. Its
 * receipt leads with the reais and prints one date (TASK-25651).
 */
export function isPixPayout(transaction: Pick<TransactionDetails, 'extraDataForDrawer'>): boolean {
    const drawer = transaction.extraDataForDrawer
    return !!drawer?.isPix && (drawer.kind === 'OFFRAMP' || drawer.kind === 'QR_PAY')
}

export function isCryptoWithdrawal(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'CRYPTO_WITHDRAW')
}

/** A Rain card *spend* (not a refund or reversal). Kind-based so refunds
 *  (REFUND/OTHER) and auth reversals are excluded. Card-spend eligibility for
 *  the "Split this bill" CTA layers a settled-status check on top — see
 *  {@link isSplittable}. */
export function isCardSpend(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'CARD_SPEND_AUTH') || isKind(transaction, 'CARD_SPEND_CLEAR')
}

/** Eligible for the "Split this bill" CTA: a QR payment, or a card spend that
 *  actually went through. This is an in-the-moment action right after paying,
 *  so a freshly-authorized card hold (`pending`) IS splittable — settlement can
 *  take days and we don't make users wait. The only card spends excluded are the
 *  ones that didn't stick: refunded, failed, and `cancelled` (the auth was
 *  reversed or expired — "Hold released, funds back on your card"). A card
 *  refund is money back, so there is no bill to split. QR pays keep their prior
 *  behaviour (splittable unless refunded/failed). */
export function isSplittable(transaction: TransactionDetails): boolean {
    if (transaction.status === 'refunded' || transaction.status === 'failed') return false
    // a refund booked as a negative card spend keeps the card-spend kind
    if (transaction.extraDataForDrawer?.cardPayment?.isRefund) return false
    if (isQRPayment(transaction)) return true
    if (isCardSpend(transaction)) return transaction.status !== 'cancelled'
    return false
}

/**
 * The Peanut user a completed send can go to again from its receipt
 * (TASK-25462), or null. Direct sends only: a paid request belongs to that
 * request, a link names no recipient, and bank, crypto, card and QR payments
 * are not to a Peanut user.
 */
export function sendAgainUsername(transaction: TransactionDetails): string | null {
    // P2P_SEND: the legacy charge-backed send, still in older histories
    if (!isDirectSendEntry(transaction) && !isKind(transaction, 'P2P_SEND')) return null
    if (transaction.direction !== 'send' || transaction.status !== 'completed') return null
    return transaction.isPeerActuallyUser ? (transaction.peer?.username ?? null) : null
}

/**
 * The destination a completed bank or Pix payout can go to again from its
 * receipt (TASK-25462), or null. `isSend`: a Pix payout to another person's
 * key, which Send repeats; the user's own payout is a withdrawal. A bank
 * send-link claim is not a payout of the viewer's. The owner's history carries
 * the raw identifier; the button shows only when it matches a saved account.
 */
export function payoutAgainDestination(
    transaction: TransactionDetails
): { identifier: string; isSend: boolean } | null {
    if (!isKind(transaction, 'OFFRAMP') || transaction.status !== 'completed') return null
    if (transaction.extraDataForDrawer?.bridgeFlow === 'BANK_SEND_LINK_CLAIM') return null
    if (transaction.direction !== 'bank_withdraw' && transaction.direction !== 'send') return null
    const identifier = transaction.bankAccountDetails?.identifier
    return identifier ? { identifier, isSend: transaction.direction === 'send' } : null
}

/** Kinds that move money across a fiat rail: bank on/off-ramps + QR pays.
 *  The anchor for the FX predicate (`isFxBearingFlow`). */
export const FIAT_RAIL_KINDS: ReadonlySet<string> = new Set(['QR_PAY', 'ONRAMP', 'OFFRAMP'])

/**
 * The API serves this entry on the public receipt page and its PDF to anyone
 * with the link. The one gate for the receipt link, the link share and the
 * anonymous PDF (TASK-24141).
 *
 * The API decides it per entry and sends it as `extraData.publicReceipt`. The
 * UI keeps no kind list of its own: the list used to live in five places
 * across the two repos, and P2P sends had no link because one copy missed
 * them. An API that does not send the flag gets no public receipt.
 */
export function hasPublicReceipt(transaction: TransactionDetails): boolean {
    return transaction.extraDataForDrawer?.publicReceipt === true
}

/** The keys `GET /history/:id` resolves a crypto deposit by. */
const RECEIPT_UUID_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RECEIPT_EVM_TX_KEY = /^tx:0x[0-9a-f]{64}$/
/** `<txHash>-<logIndex>`, the uuid a deposit history row carries. */
const RECEIPT_DEPOSIT_ROW_KEY = /^0x[0-9a-f]{64}-\d{1,10}$/i

/**
 * Can a document for this entry actually be fetched?
 *
 * Every other kind carries the id the history route resolves. A crypto
 * deposit carries one of three: the intent uuid, the `tx:` surrogate the
 * success screen builds, or its history row's `<hash>-<logIndex>` uuid. The
 * row key 404'd until the route learned to read it, which is why Share and
 * Download were withheld from deposits opened from history.
 *
 * Solana and Tron were where that was reported, but the chain never changed
 * the key. A deposit on either is bridged to Arbitrum and the watcher records
 * that settlement transfer, so its receipt is keyed on an EVM hash like every
 * other deposit's. Nothing here needs to know which chain the money came from,
 * and a base58 id is still not lowercased anywhere on the way in.
 */
export function hasResolvableReceiptDocument(transaction: TransactionDetails): boolean {
    if (kindOf(transaction) !== 'CRYPTO_DEPOSIT') return true
    const id = transaction.id ?? ''
    return RECEIPT_UUID_KEY.test(id) || RECEIPT_EVM_TX_KEY.test(id) || RECEIPT_DEPOSIT_ROW_KEY.test(id)
}

// Renders "Completed" label for the timestamp row instead of "Sent"/"Received".
// One-shot bank/onchain flows.
export function usesCompletedTimestampLabel(transaction: TransactionDetails): boolean {
    const k = kindOf(transaction)
    return k === 'ONRAMP' || k === 'OFFRAMP' || k === 'CRYPTO_WITHDRAW' || k === 'CRYPTO_DEPOSIT'
}

/** True for any Rain card-spend or card-refund entry. The transformer fills
 *  `extraDataForDrawer.cardPayment` for both — that's the discriminator. */
export function isCardPaymentEntry(transaction: TransactionDetails): boolean {
    return transaction.extraDataForDrawer?.cardPayment != null
}

/**
 * True when a failed card spend declined for low balance (`account credit limit
 * exceeded`, `insufficient_funds`, etc.) — never for spending limits, locked
 * cards, merchant/MCC blocks, CVV/expiry/PIN errors, wallet allowance failures,
 * or refunds. Drives the one-tap Add money primary action on the receipt.
 */
export function isInsufficientBalanceCardDecline(transaction: TransactionDetails): boolean {
    if (transaction.status !== 'failed') return false
    const card = transaction.extraDataForDrawer?.cardPayment
    if (!card || card.isRefund) return false
    const trimmed = card.declineReason?.trim()
    const cleanReason = trimmed && !/^[-_]{1,3}$/.test(trimmed) ? trimmed : null
    if (!cleanReason && !card.declineCategory) return false
    return declineReasonCode(cleanReason, card.declineCategory, card.merchantMcc) === 'insufficientBalance'
}

/** Flows that cross fiat ↔ USD and therefore carry an FX rate worth showing:
 *  bank on/off-ramps, QR pays, and Rain card spends + refunds. Gating the
 *  exchange-rate row on this (rather than a hand-kept `direction` allow-list)
 *  is what stops the "forgot to add the new direction" bug class — card
 *  refunds arrive as `direction: 'receive'` and were silently missed before.
 *  The currency-block / non-stablecoin / not-cancelled checks still apply on
 *  top; this only answers "is this the kind of flow that has an FX rate".
 *
 *  The card arm MUST stay `isCardPaymentEntry` (block-based), not a kind
 *  check: card refunds can arrive with kind `OTHER`/`REFUND` (legacy rows the
 *  fallback routes to cardRefund via `parentRainTxId`), so a pure-kind
 *  "simplification" would silently drop their FX rate again. */
export function isFxBearingFlow(transaction: TransactionDetails): boolean {
    const k = kindOf(transaction)
    return (!!k && FIAT_RAIL_KINDS.has(k)) || isCardPaymentEntry(transaction)
}

/** A Rewards payback (rewards v3): what Rewards sent to the wallet for a card or QR payment. */
export function isRewardPayback(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'REWARD_PAYOUT')
}

/** Money Peanut rewards sent: a perk (v2) or a Rewards payback (v3). Both read as the star reward, never as a person. */
export function isPerkReward(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'PERK_REWARD') || isRewardPayback(transaction)
}

/** Kinds that earn an invite-friends nudge on a completed receipt: the user
 *  just paid or moved money out.
 *
 *  Kind-based for the same reason as {@link isFxBearingFlow}: gating on a
 *  hand-kept `['send','withdraw','bank_withdraw']` direction allow-list silently
 *  dropped every QR pay AND every card spend — both arrive as
 *  `direction: 'qr_payment'` (strategies/intent/card.ts).
 *
 *  Out on purpose: CARD_AUTH_REVERSAL (the charge never stuck), ONRAMP (a
 *  deposit, not a payment), PERK_REWARD / CRYPTO_DEPOSIT / REFUND (inbound). */
const REFERRAL_NUDGE_KINDS: ReadonlySet<string> = new Set([
    'SEND_LINK',
    'SEND_LINK_CLAIM',
    'DIRECT_TRANSFER',
    'P2P_SEND', // legacy charge-backed sends — same outbound payment as DIRECT_TRANSFER
    'P2P_REQUEST_FULFILL',
    'CRYPTO_WITHDRAW',
    'OFFRAMP',
    'QR_PAY',
    'CARD_SPEND_AUTH',
    'CARD_SPEND_CLEAR',
])

/** Directions where the viewer is the RECEIVING side. Several nudge kinds are
 *  role-polymorphic: CRYPTO_WITHDRAW + RECIPIENT → 'add', SEND_LINK + RECIPIENT
 *  → 'claim_external'. Without this block the receiving side would be nudged for
 *  a payment it did not make.
 *
 *  'bank_claim' is ambiguous — the paying sender AND a user viewing their own
 *  claim-to-bank both see it — so it stays blocked until the predicate can see
 *  the viewer role. 'bank_request_fulfillment' is deliberately absent: the
 *  strategy assigns it only to userRole SENDER (p2p-send.ts). */
const INBOUND_DIRECTIONS: ReadonlySet<TransactionDirection> = new Set([
    'receive',
    'add',
    'bank_claim',
    'bank_deposit',
    'claim_external',
    'request_received',
    'request_sent',
])

export function hasReferralNudge(transaction: TransactionDetails): boolean {
    const k = kindOf(transaction)
    return !!k && REFERRAL_NUDGE_KINDS.has(k) && !INBOUND_DIRECTIONS.has(transaction.direction)
}

// SEND_LINK kind covers the entire link lifecycle: created, claimed,
// reclaimed-by-self. Receipt CTAs (QR, Share, Cancel) gate on this.
export function isSendLinkEntry(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'SEND_LINK')
}

// Request-pot rollups arrive as P2P_REQUEST_FULFILL + isRequestPotRollup
// flag; individual request payments arrive as plain P2P_REQUEST_FULFILL.
// Both gate the request-shaped UI.
export function isRequestEntry(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'P2P_REQUEST_FULFILL')
}

// Wallet-to-wallet direct send.
export function isDirectSendEntry(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'DIRECT_TRANSFER')
}

// Any bank-rail deposit (Bridge or Manteca).
export function isOnrampEntry(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'ONRAMP')
}

// Manteca-flavoured onramp specifically (renders the ARS/BRL deposit-info
// row). Bridge + Manteca share the ONRAMP kind, so provider is the
// positive-identity discriminator.
export function isMantecaOnrampEntry(transaction: TransactionDetails): boolean {
    return isKind(transaction, 'ONRAMP') && transaction.extraDataForDrawer?.provider === 'MANTECA'
}

// the peer has a profile when the transformer identifies a real Peanut user
// with a username. presentation types must not narrow that fact: bank-fulfilled
// requests and future flows can also have a real user as their peer. links, raw
// addresses, userId fallbacks, and generated labels do not resolve to profile
// pages. this rule is shared by the history row and receipt header so the
// surfaces cannot drift.
export function hasUserProfile(transaction: TransactionDetails): boolean {
    const userName = transaction.userName
    return (
        !!transaction.isPeerActuallyUser &&
        !transaction.extraDataForDrawer?.isLinkTransaction &&
        !!userName &&
        !transaction.nameKey &&
        !isCryptoAddress(userName) &&
        !isUuid(userName)
    )
}

// these presentation types render the peer's initials/avatar. bank and wallet
// types render a rail or account icon, which must stay inert even when the
// counterparty name links to a real profile.
const USER_PROFILE_AVATAR_TYPES: ReadonlySet<string> = new Set(['send', 'request', 'receive'])

export function hasUserProfileAvatar(transaction: TransactionDetails): boolean {
    const transactionCardType = transaction.extraDataForDrawer?.transactionCardType
    return hasUserProfile(transaction) && !!transactionCardType && USER_PROFILE_AVATAR_TYPES.has(transactionCardType)
}
