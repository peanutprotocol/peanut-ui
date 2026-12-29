import { LOGO } from '@/assets/brand'
import { MERCADO_PAGO, PIX } from '@/assets/payment-apps'
import { type TransactionDetails } from '@/components/TransactionDetails/transactionTransformer'
import { readSendLinkPassword } from '@/utils/send-link-password'
import { formatUnits } from 'viem'
import { type Hash } from 'viem'
import { getTokenDetails } from '@/utils/token.utils'
import { loadChainRegistry, needsChainRegistry } from '@/utils/chain-registry'
import { getCachedCurrencyPrice } from '@/app/actions/currency'
import { isQuotableCurrency } from '@/constants/quotable-currencies.consts'
import { type ChargeEntry } from '@/services/services.types'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import type { paths } from '@/types/api.generated'
import { payLinkUrl, shareableUrl } from '@/utils/url.utils'
import { type IconStatusType } from '@/components/Global/Badges/Badge'
import {
    type DepositReturnReasonCode,
    type TransactionDirection,
} from '@/components/TransactionDetails/transaction-types'
import { hasPublicReceipt } from '@/components/TransactionDetails/transaction-predicates'

export enum EHistoryUserRole {
    SENDER = 'SENDER',
    RECIPIENT = 'RECIPIENT',
    BOTH = 'BOTH',
    NONE = 'NONE',
}

// This comes from the backend, only add if added in the backend
// Merge of statuses of charges, sendlinks and manteca and bridge transfers
export enum EHistoryStatus {
    STARTING = 'STARTING',
    ACTIVE = 'ACTIVE',
    WAITING = 'WAITING',
    PAUSED = 'PAUSED',
    COMPLETED = 'COMPLETED',
    CANCELLED = 'CANCELLED',
    EXPIRED = 'EXPIRED',
    FAILED = 'FAILED',
    NEW = 'NEW',
    PENDING = 'PENDING',
    SIGNED = 'SIGNED',
    creating = 'creating',
    completed = 'completed',
    CLAIMING = 'CLAIMING',
    CLAIMED = 'CLAIMED',
    AWAITING_FUNDS = 'AWAITING_FUNDS',
    IN_REVIEW = 'IN_REVIEW',
    FUNDS_RECEIVED = 'FUNDS_RECEIVED',
    PAYMENT_SUBMITTED = 'PAYMENT_SUBMITTED',
    PAYMENT_PROCESSED = 'PAYMENT_PROCESSED',
    UNDELIVERABLE = 'UNDELIVERABLE',
    RETURNED = 'RETURNED',
    REFUNDED = 'REFUNDED',
    CANCELED = 'CANCELED',
    ERROR = 'ERROR',
    approved = 'approved',
    pending = 'pending',
    refunded = 'refunded',
    canceled = 'canceled', // historical DEPRECATED_SIMPLEFI rows, canceled with only one l
    expired = 'expired',
    OPEN = 'OPEN',
    CLOSED = 'CLOSED',
}

// Bridge's HistoryEntry.status is always the UPPER_CASE Prisma
// BridgeTransferState (peanut-api-ts src/db/history.ts:844, `status:
// bridgeState`) — Bridge's own webhook/API strings are lowercase, but
// `bridgeStateFromString` normalizes them before that value is ever stored
// or projected to the FE (peanut-api-ts src/bridge/ledger.ts). RETURNED and
// UNDELIVERABLE are terminal Bridge states that were simply missing here.
export const FINAL_STATES: HistoryStatus[] = [
    EHistoryStatus.COMPLETED,
    EHistoryStatus.EXPIRED,
    EHistoryStatus.CLAIMED,
    EHistoryStatus.PAYMENT_PROCESSED,
    EHistoryStatus.REFUNDED,
    EHistoryStatus.CANCELED,
    EHistoryStatus.ERROR,
    EHistoryStatus.RETURNED,
    EHistoryStatus.UNDELIVERABLE,
    EHistoryStatus.CLOSED,
]

/** Every history row arrives with this literal type. The actual flow is
 *  discriminated by `extraData.kind`. */
export type HistoryEntryType = 'TRANSACTION_INTENT'
export type HistoryUserRole = `${EHistoryUserRole}`
export type HistoryStatus = `${EHistoryStatus}`

/** The intent's own status as `GET /history/:entryId` sends it, before `status` folds it into PENDING. */
export type HistoryIntentStatus = NonNullable<
    NonNullable<
        paths['/history/{entryId}']['get']['responses'][200]['content']['application/json']['extraData']
    >['intentStatus']
>

/** Who a Pix payout paid, as `GET /history/:entryId` sends it: raw to its owner, viewer-safe to anyone else (TASK-25651). */
export type PixPayoutView = NonNullable<
    NonNullable<
        paths['/history/{entryId}']['get']['responses'][200]['content']['application/json']['extraData']
    >['pixPayout']
>

/** How an entry's money moved, as `GET /history/:entryId` and the list send it ('PIX'). */
export type PaymentMethodView = NonNullable<
    NonNullable<
        paths['/history/{entryId}']['get']['responses'][200]['content']['application/json']['extraData']
    >['paymentMethod']
>

/** A Pix deposit's code state as `GET /history/:entryId` sends it, to its owner only. */
export type PixDepositView = NonNullable<
    NonNullable<
        paths['/history/{entryId}']['get']['responses'][200]['content']['application/json']['extraData']
    >['pixDeposit']
>

/** What Rewards paid back on a card or QR payment, to its owner only (TASK-25308). */
export type RewardsPaidBackView = NonNullable<
    NonNullable<
        paths['/history/{entryId}']['get']['responses'][200]['content']['application/json']['extraData']
    >['rewardsPaidBack']
>

/** A Pix withdrawal's or QR payment's recovery as the history sends it; null when it has none. */
export type PixRecoveryView = NonNullable<
    paths['/history/{entryId}']['get']['responses'][200]['content']['application/json']['extraData']
>['pixRecovery']

/** What a payment to Peanut itself, or its refund, was for. */
export type CompanyCharge = 'unlock' | 'unlock_refund' | 'bank_account' | 'bank_account_refund'

/**
 * Wire-shape extra-data carried on every HistoryEntry. Pre-this-type,
 * the field was `Record<string, any>` — every consumer did an implicit
 * cast and silent drift between BE writes and FE reads was invisible to
 * the type system.
 *
 * Each field is optional because different BE projectors emit different
 * subsets (Manteca emits `receipt`, Bridge emits `depositInstructions`,
 * card spends emit the merchant/decline cluster, etc.). The interface
 * documents the full superset; the deep object shapes are left loose
 * (`Record<string, unknown>` / aliased typed shapes from
 * `transactionTransformer.ts`) so the transformer keeps doing the
 * boundary cast — but every scalar field now has a concrete type.
 *
 * If you add a field at a BE projector, mirror it here. If you stop
 * reading one on the FE, remove it here.
 */
export interface HistoryEntryExtraData {
    /** On a Pix deposit only: whether its code can still be paid. Read it through `pixCodePayable`. */
    pixDeposit?: PixDepositView
    /** On a Pix deposit the provider received and gave back, to every viewer (the shared receipt
     *  too); absent otherwise. Why it went back (`returnReason`) goes to the owner only. */
    pixReturned?: true
    /** On an Avenia Pix payout (a withdrawal, a send or a QR payment), to every viewer: the key it
     *  paid, who was paid, their bank and the Pix transaction ID. The owner reads raw values; anyone
     *  else gets a CPF key masked and no holder name on an own-account payout. `ownAccount` false: a
     *  send to another person. */
    pixPayout?: PixPayoutView
    /** On an Avenia Pix withdrawal, send or QR payment only: its recovery, null when it has none. */
    pixRecovery?: PixRecoveryView
    /** How the money moved, on list and detail entries: 'PIX' on every Pix transaction of every
     *  provider (peanut-api-ts#2151). Read it through `isPixEntry`. */
    paymentMethod?: PaymentMethodView
    /** The intent's own status, which `status` folds into PENDING (a Pix withdrawal is
     *  AWAITING_USER_ACTION until it is signed, PROCESSING after). */
    intentStatus?: HistoryIntentStatus
    // Wire-shape discriminators. Pinned to string at this layer;
    // downstream `extraDataForDrawer` narrows to `IntentKind` and
    // `Provider` after the transformer runs.
    kind?: string
    provider?: string
    mantecaDepositExpired?: true
    // Bridge flow disambiguation — distinguishes the four Bridge sub-paths
    // that share an intent kind (ONRAMP / OFFRAMP / BANK_SEND_LINK_CLAIM /
    // GUEST_DIRECT_SEND).
    bridgeFlow?: 'ONRAMP' | 'OFFRAMP' | 'BANK_SEND_LINK_CLAIM' | 'GUEST_DIRECT_SEND'
    /** The API serves this entry on the public receipt page
     *  (`/receipt/<id>?kind=<kind>`) and its PDF to anyone with the link,
     *  without the owner-only fields. The API decides it per entry
     *  (peanut-api-ts `src/routes/user/history-receipt-access.ts`) and sends it
     *  on the feed and on `GET /history/:entryId`. Absent means no public
     *  receipt. */
    publicReceipt?: boolean
    /** a payment to Peanut itself, or its refund: the account unlock, or a paid bank account */
    companyCharge?: CompanyCharge
    // Request-pot rollup discriminator — single P2P_REQUEST_FULFILL entry
    // that summarises a request pot's contributors rather than an
    // individual fulfilment.
    isRequestPotRollup?: boolean
    /** Request-pot rollups only: USD received by bank deposit, as a decimal
     *  string. Already inside `totalAmountCollected`; sent apart so a rollup
     *  repeated across history pages adds it once (`mergeRepeatedEntry`). */
    receivedAmount?: string
    /** Request rollups only: the requester opted in to payment by bank
     *  transfer. Written by the API request rollup; the requester's drawer
     *  gates on it before asking for the bank details. */
    bankInstructionsShared?: boolean
    /** Request rollups only: the amount the requester asked, in `requestCurrency`
     *  (decimal string). The USD figures stay the money truth. */
    requestedAmount?: string
    /** Request rollups only: the currency the requester asked in (EUR, BRL…). */
    requestCurrency?: string

    // Common fields
    link?: string
    fulfillmentType?: 'bridge' | 'wallet'
    bridgeTransferId?: string
    usdAmount?: string
    /** CRYPTO_WITHDRAW only: whether the network fee is known yet.
     *  `pending` until the delivery settles, `settled` once it has, `unknown`
     *  when the ledger booked no fee it could stand behind (and on any failed
     *  or cancelled row). Absent on every other kind. */
    networkFeeStatus?: 'pending' | 'settled' | 'unknown'
    /** CRYPTO_WITHDRAW only: the network fee deducted from the withdrawal, in
     *  USD — the same number as the ledger FEE entry. A number only when
     *  `networkFeeStatus` is `settled` (`0` when nothing was deducted). Already
     *  inside `usdAmount`, which is the gross that left the wallet. */
    networkFeeUsd?: number | null
    /** CRYPTO_WITHDRAW only: what the destination received, as a decimal
     *  string. Set when the fee settled and something was deducted. */
    deliveredUsd?: string | null
    /** CRYPTO_WITHDRAW only: Rhino's quoted fee in USD while the fee is
     *  `pending`, shown as an estimate until it settles; null once settled or
     *  unknown, and on a same-chain withdrawal. */
    quotedFeeUsd?: number | null
    /** Flat fee a paid USD payout rail (wire) withheld, in USD; absent when free. */
    payoutFeeUsd?: number | null
    /** The rail a Bridge payout went out on ('ach_same_day', 'wire', …). */
    payoutRail?: string | null
    /** A settled Avenia Pix entry: its flat fee in reais, sent only with `receipt.exchange_rate`,
     *  which holds the variable fees (TASK-24967). */
    providerFeeBrl?: string | null
    /** A Bridge EUR deposit: Peanut's EUR deposit fee as Bridge withheld it, in euros; absent when none. */
    depositFeeEur?: string | null
    /** A card or QR payment that Rewards pay back; absent on an older API and on the shared receipt. */
    rewardsPaidBack?: RewardsPaidBackView
    /** Server-authenticated delivery proof from Rhino's BRIDGE_EXECUTED
     *  webhook. Both fields appear together and only after destination finality. */
    destinationTxHash?: string
    destinationChain?: string
    // Crypto address-book nickname for the viewer's CRYPTO_WITHDRAW destination
    // (BE joins it at read time; absent when the address is not saved).
    savedAddressNickname?: string
    haveSentMoneyToUser?: boolean
    /** Token-transfer block number — `string` from indexer, sometimes `number`
     *  from on-chain webhooks. Treated as a presence signal, not parsed. */
    blockNumber?: string | number

    // Reaper-set on FAILED transitions for orphaned PENDING intents.
    failReason?: string | null

    /**
     * A deposit on a standing account whose refund is on its way back to the
     * payer. The intent stays non-terminal and carries this flag (peanut-api-ts
     * `src/db/history.ts`), so the status alone reads as an ordinary deposit
     * still in progress.
     */
    refundInFlight?: boolean | null
    /** Why a standing-account deposit went back to the payer, once the API
     *  knows. Owner-only. `text` is the provider's wording, for support. */
    returnReason?: { code: DepositReturnReasonCode; text: string | null } | null
    /** The reference the payer's bank finds that returned deposit by, and when it was sent back.
     *  Owner-only; absent until the provider gives them. */
    returnReference?: string | null
    returnedAt?: string | null
    /** A Bridge deposit with no credit of its own (TASK-23245):
     *  `verification` is a bank's account-check micro-deposit the user reads
     *  and types into the other app; `below_minimum` is under the rail
     *  minimum and waits for the next deposit; `added_to_next_deposit` was
     *  under it and a later deposit's credit includes it. Absent on every
     *  normal deposit. */
    depositKind?: 'verification' | 'below_minimum' | 'added_to_next_deposit'
    /** The sender as the provider reported it, e.g. "CHARLES SCHWAB". */
    senderName?: string | null
    /** The exact amount and ISO currency the bank sent, shown instead of the
     *  converted USD amount on the deposit kinds above. */
    depositAmount?: string | null
    depositCurrency?: string | null
    /** Both below-minimum kinds: the rail minimum, in `depositCurrency`. */
    minimumAmount?: string | null
    /** What the payer wrote on a bank transfer into a deposit account.
     *  Third-party text, so the API sends it to the account owner only. */
    senderReference?: string | null
    /** The reference WE sent the provider on a fiat payout, read back from
     *  the stored destination (peanut-api-ts `outgoingPaymentReference`).
     *  What we asked for, not what the receiving bank printed. Owner-only. */
    paymentReference?: string | null

    // Card-spend cluster. Populated for Rain CARD_SPEND / card-refund
    // intents only.
    parentRainTxId?: string | null
    /** BE-classified refund flag (serializer-time). True for kind=REFUND (any
     *  provider) and negative-amount card-spend auths. Mirrors the BE
     *  `mapGenericIntent` projector; the FE also derives defensively from the
     *  wire amount so this works before the BE change ships. */
    isRefund?: boolean
    /** On the refund of a Manteca withdrawal, owner only: the transfer whose money it gives back. */
    refundedTxHash?: string
    rainTransactionId?: string | null
    cardAuthAmount?: string | null
    cardSettledAmount?: string | null
    cardLocalAmount?: string | null
    cardLocalCurrency?: string | null
    settlementAdjusted?: boolean
    cancellationReason?: string | null
    declineReason?: string | null
    declineCategory?: string | null
    merchantName?: string | null
    merchantCategory?: string | null
    merchantCity?: string | null
    merchantCountry?: string | null
    merchantMcc?: string | null
    merchantLogo?: string | null
    merchantId?: string | null

    // Dispute lifecycle. Set when Rain has fired any dispute.* webhook for
    // the spend. Transformer narrows into TransactionDetails.cardPayment.dispute.
    dispute?: {
        rainDisputeId?: string
        status?: 'pending' | 'inReview' | 'accepted' | 'rejected' | 'canceled' | 'resolvedByMerchant'
        type?: string
        createdAt?: string
        resolvedAt?: string | null
        textEvidence?: string | null
        evidenceRequestedMessage?: string | null
        evidenceRequestedAt?: string | null
        chargebackRainTxId?: string | null
        chargebackCreatedAt?: string | null
    } | null

    // Perk reward + claim metadata. Shapes match
    // TransactionDetails.extraDataForDrawer.perk* — kept loose here to
    // avoid a cross-import; transformer narrows.
    perkReward?: Record<string, unknown>
    perk?: Record<string, unknown>

    // Sendlink-create fields — written when the FE creates a sendlink so
    // the claim URL can be rebuilt at history-render time from
    // localStorage's password store.
    contractVersion?: string
    depositIdx?: string | number
    /** Wire key used to look up the password in localStorage. The BE writes
     *  this for SEND_LINK intents so the claim URL rebuilds reliably when
     *  the row's `uuid` is the intent id rather than the link pubKey. */
    parentSendLinkPubKey?: string

    // Bridge bank-deposit instructions. Renders the depositInstructions
    // row on the receipt.
    depositInstructions?: Record<string, unknown>

    // Manteca / Bridge offramp receipt block. Manteca writes
    // `receipt.depositDetails`; Bridge writes the broader receipt shape.
    receipt?: Record<string, unknown>
}

export type HistoryEntry = {
    uuid: string
    type: HistoryEntryType
    timestamp: Date
    amount: string
    currency?: {
        amount: string
        code: string
    }
    txHash?: string
    chainId: string
    tokenSymbol: string
    tokenAddress: string
    status: HistoryStatus
    userRole: HistoryUserRole
    attachmentUrl?: string
    memo?: string
    cancelledAt?: Date | string
    senderAccount?:
        | {
              identifier: string
              type: string
              isUser: boolean
              username?: string | undefined
              fullName?: string
              userId?: string
              showFullName?: boolean
              /** Counterparty's picked profile avatar (TASK-22625). Absent for a
               *  non-user account, and on an API that predates the field. */
              avatarKey?: string | null
          }
        | undefined
    recipientAccount: {
        identifier: string
        type: string
        isUser: boolean
        username?: string | undefined
        fullName?: string
        userId?: string
        showFullName?: boolean
        /** Counterparty's picked profile avatar (TASK-22625). */
        avatarKey?: string | null
        /** Only in the copy saved on the device (queryPersistence): a withdrawal's flag country, kept
         *  in place of the account number, which stays out. The Activity row's flag reads it. */
        countryCode?: string
    }
    extraData?: HistoryEntryExtraData
    claimedAt?: string | Date
    createdAt?: string | Date
    completedAt?: string | Date
    isVerified?: boolean
    points?: number
    /** Provider fee in USD (human units, e.g. 0.01). Populated by bridge offramp/onramp. */
    fee?: number
    isRequestLink?: boolean // true if the transaction is a request pot link
    charges?: ChargeEntry[]
    totalAmountCollected?: number
    /** App language of the payer (BCP 47), for the receipt's link preview; GET /history/:entryId only.
     *  Null when unknown; absent on an API before peanut-api-ts#2550. */
    initiatorLocale?: string | null
}

export function isFinalState(transaction: Pick<HistoryEntry, 'status'>): boolean {
    return FINAL_STATES.includes(transaction.status)
}

/** How long a receipt keeps asking for a late change on a completed entry (a
 *  network fee, a Rewards payback). Some updates never arrive. */
export const SETTLE_WINDOW_MS = 10 * 60_000

/**
 * True while an entry can still change what its receipt says: it is not in a
 * final state yet, or it completed less than ten minutes ago and its network
 * fee is still pending. Legacy cross-chain withdrawals complete before the
 * bridge reports the delivery, so the fee lands on an already-completed row.
 */
export function isSettling(entry: Pick<HistoryEntry, 'status' | 'completedAt' | 'extraData'>, now: number): boolean {
    if (!isFinalState(entry)) return true
    if (entry.extraData?.networkFeeStatus !== 'pending' || !entry.completedAt) return false
    const completedAt = new Date(entry.completedAt).getTime()
    return Number.isFinite(completedAt) && now - completedAt < SETTLE_WINDOW_MS
}

/** The public receipt page of an entry, or undefined when the API serves the
 *  entry to no one but its participants. A stamped action link (a pay or
 *  claim link) is not a receipt, so it never stands in for one. */
export function getReceiptUrl(transaction: TransactionDetails, origin?: string): string | undefined {
    const kind = transaction.extraDataForDrawer?.kind
    if (!kind || !hasPublicReceipt(transaction)) return undefined
    return shareableUrl(`/receipt/${transaction.id}?kind=${kind}`, origin)
}

/**
 * A flow that builds its receipt from its own state (a QR payment, a payment
 * success screen) has no public-receipt flag until the history entry loads.
 * Copy the API's flag from the entry, so that receipt shares the same link as
 * the one in Activity.
 */
export function withPublicReceipt(receipt: TransactionDetails, entry: HistoryEntry | undefined): TransactionDetails {
    if (!entry?.extraData?.publicReceipt || !receipt.extraDataForDrawer) return receipt
    return { ...receipt, extraDataForDrawer: { ...receipt.extraDataForDrawer, publicReceipt: true } }
}

export function getAvatarUrl(transaction: TransactionDetails): string | undefined {
    if (transaction.extraDataForDrawer?.rewardData?.avatarUrl) {
        return transaction.extraDataForDrawer.rewardData.avatarUrl
    }
    // A Pix transaction leads with the Pix logo, the Activity row and the receipt alike; the title
    // keeps the person's or the merchant's name.
    if (transaction.extraDataForDrawer?.isPix) return PIX
    if (transaction.extraDataForDrawer?.isPeanutCharge) return LOGO.src
    const kind = transaction.extraDataForDrawer?.kind
    const provider = transaction.extraDataForDrawer?.provider
    if (kind === 'QR_PAY' && provider === 'MANTECA') {
        switch (transaction.currency?.code) {
            case 'ARS':
                return MERCADO_PAGO
            case 'BRL':
                return PIX
            default:
                return undefined
        }
    }
    // Historical QR_PAY rows from removed providers (e.g. DEPRECATED_SIMPLEFI)
    // fall through to undefined → the generic default avatar.
    return undefined
}

// Whether each status's amount carries the +/- sign. Sign-less statuses are
// the ones where the amount didn't (or won't) move AND that carry their own
// visual treatment in TransactionCard (line-through / de-emphasis) — a sign
// there would be misleading. Live/reserved statuses get a sign so long-lived
// `pending` rows — notably Rain card AUTHs that sit unsettled for hours —
// stay consistent with their completed siblings instead of rendering a bare
// `$30.24` next to a peer's `-$30.24`.
// An exhaustive Record (not a Set) on purpose: adding a IconStatusType forces
// an explicit sign decision here at compile time, keeping this in lockstep
// with the status styling in TransactionCard.
const STATUS_SHOWS_SIGN: Record<IconStatusType, boolean> = {
    completed: true,
    pending: true,
    processing: true,
    soon: true,
    closed: true,
    cancelled: false,
    failed: false,
    refunded: false,
}

// Status families for the states-board amount treatment (board 17966:12128).
// One source next to STATUS_SHOWS_SIGN so sign, strikethrough, and grey-out
// stay in lockstep — TransactionCard consumes these instead of re-listing.
export const PENDING_AMOUNT_STATUSES: ReadonlySet<IconStatusType> = new Set(['pending', 'processing', 'soon'])
export const STRUCK_AMOUNT_STATUSES: ReadonlySet<IconStatusType> = new Set(['cancelled', 'failed', 'refunded'])

/**
 * Open requests — unfulfilled request links (direction `request_sent` /
 * `request_received`) and request-pot rollups — are exempt from the pending
 * treatment (no pending pill, no greyed amount) in both the history row and
 * the receipt head. Per the states board (17966:12128) the greyed amount +
 * pending badge mean "money is moving"; an open request has no money in
 * flight. A request FULFILMENT that is settling arrives as direction
 * `receive` / `send` and keeps the pending treatment.
 */
export function isOpenRequestDisplay(tx: Pick<TransactionDetails, 'direction' | 'isRequestPotLink'>): boolean {
    return tx.direction === 'request_sent' || tx.direction === 'request_received' || !!tx.isRequestPotLink
}

// Direction → balance-change sign. A `Record` (not a switch) so the compiler
// enforces exhaustiveness: adding a `TransactionDirection` without a sign is a
// build error, not a silent `''` at runtime.
// Both directions carry a sign: "-$38" out, "+$38" in. The states board
// (17966:12128) draws incoming unsigned, but a signed inflow reads faster in
// a mixed feed and matches what people expect from a money app — ruled by
// Slava 2026-08-28 over the board. Vlad updates the board to match.
const DIRECTION_TO_SIGN: Record<TransactionDirection, '-' | '+'> = {
    send: '-',
    withdraw: '-',
    bank_withdraw: '-',
    bank_claim: '-',
    claim_external: '-',
    qr_payment: '-',
    receive: '+',
    // a received request is money coming TO the viewer (they created it)
    request_received: '+',
    request_sent: '+',
    add: '+',
    bank_deposit: '+',
    // NOT an inflow: p2p-send emits this for the SENDER of a bridge-fulfilled
    // request — the viewer is paying via bank rails, so their balance drops.
    // It sits with the inbound names purely because of its wording.
    bank_request_fulfillment: '-',
}

/** Returns the sign of the transaction, based on the direction and status of the transaction. */
export function getTransactionSign(transaction: Pick<TransactionDetails, 'direction' | 'status'>): '-' | '+' | '' {
    if (transaction.status && !STATUS_SHOWS_SIGN[transaction.status]) {
        return ''
    }
    return DIRECTION_TO_SIGN[transaction.direction]
}

/** Completes a history entry by adding additional data and formatting the amount. */
export async function completeHistoryEntry(entry: HistoryEntry): Promise<HistoryEntry> {
    // Receipts name the entry's chain synchronously (transactionTransformer), so
    // every history row passes here first and loads the chain registry when its
    // chain needs it. A failed load only leaves the chain name out.
    if (needsChainRegistry(entry.chainId)) await loadChainRegistry().catch(() => undefined)
    const extraData = entry.extraData ?? {}
    const kind = extraData.kind
    let link: string = ''
    let tokenSymbol: string = ''
    let usdAmount: string = ''
    switch (kind) {
        case 'SEND_LINK': {
            // localStorage stores passwords keyed by sendLinkPubKey; the BE
            // writes that key onto the intent extraData so the lookup
            // works whether the row's `uuid` is the intent id or the pubKey.
            const lookupKey = extraData.parentSendLinkPubKey ?? entry.uuid
            const password = readSendLinkPassword(lookupKey)
            const { contractVersion, depositIdx } = extraData
            if (password) {
                link = shareableUrl(`/claim?c=${entry.chainId}&v=${contractVersion}&i=${depositIdx}#p=${password}`)
            }
            const tokenDetails = getTokenDetails({
                tokenAddress: entry.tokenAddress as Hash,
                chainId: entry.chainId,
            })
            // BE emits SEND_LINK amount as a decimal string ("2.00") via
            // mapGenericIntent → formatAmount. BigInt() throws on decimals;
            // .toString() is consistent with P2P_REQUEST_FULFILL / DIRECT_TRANSFER
            // (other kinds also routed through mapGenericIntent).
            usdAmount = entry.amount.toString()
            tokenSymbol = tokenDetails?.symbol ?? ''
            break
        }
        case 'P2P_REQUEST_FULFILL': {
            // Request pots and individual request links both arrive here.
            // Pots write `isRequestLink` true on the rollup row.
            if (entry.isRequestLink) {
                const tokenCurrency = entry.tokenSymbol
                const tokenAmount = entry.amount
                link = payLinkUrl(
                    `/${entry.recipientAccount.username || entry.recipientAccount.identifier}/${tokenAmount}${tokenCurrency}?id=${entry.uuid}`
                )
            } else {
                link = payLinkUrl(
                    `/${entry.recipientAccount.username || entry.recipientAccount.identifier}?chargeId=${entry.uuid}`
                )
            }
            tokenSymbol = entry.tokenSymbol
            usdAmount = entry.amount.toString()
            break
        }
        case 'DIRECT_TRANSFER': {
            link = payLinkUrl(
                `/${entry.recipientAccount.username || entry.recipientAccount.identifier}?chargeId=${entry.uuid}`
            )
            tokenSymbol = entry.tokenSymbol
            usdAmount = entry.amount.toString()
            break
        }
        case 'CRYPTO_DEPOSIT': {
            const details = getTokenDetails({
                tokenAddress: entry.tokenAddress as Hash,
                chainId: entry.chainId,
            })
            tokenSymbol = details?.symbol ?? entry.tokenSymbol
            if (entry.extraData?.blockNumber) {
                // direct deposits are always in wei
                usdAmount = formatUnits(BigInt(entry.amount), PEANUT_WALLET_TOKEN_DECIMALS)
            } else {
                usdAmount = entry.amount.toString()
            }
            break
        }
        case 'ONRAMP': {
            tokenSymbol = entry.tokenSymbol
            usdAmount = entry.amount.toString()
            if (entry.currency?.code) {
                entry.currency.code = entry.currency.code.toUpperCase()
            }
            // ONRAMP's `currency.amount` is the fiat SOURCE amount Bridge was
            // asked to transfer — known synchronously at intent creation, so
            // (unlike OFFRAMP below) it's already correct even while pending.
            // What's unreliable pre-receipt is `usdAmount` here (the PRIMARY
            // displayed figure): a receipt-less Bridge intent books the fiat
            // magnitude as crypto 1:1 (see bridge/legs.ts on the API side),
            // which is off by the exchange rate for non-1:1 pairs (MXN ~18x).
            // That's the top-line amount, not an annotation — always correct
            // it, pending or not; unlike OFFRAMP's secondary "≈ CODE" line,
            // there's no safe "blank it" fallback for the primary amount.
            // `currency.code` is data, and it is not always a currency: an
            // intent denominated in the token itself carries "USDC" here, which
            // no FX provider quotes. Asking anyway threw on every history
            // render and corrected nothing.
            if (
                usdAmount === entry.currency?.amount &&
                entry.currency?.code &&
                entry.currency.code !== 'USD' &&
                isQuotableCurrency(entry.currency.code)
            ) {
                try {
                    const price = await getCachedCurrencyPrice(entry.currency.code)
                    usdAmount = (Number(entry.currency.amount) / price.buy).toString()
                } catch {
                    // Reported once per provider request by the FX layer, not once per row.
                }
            }
            break
        }
        case 'OFFRAMP': {
            tokenSymbol = entry.tokenSymbol
            usdAmount = entry.amount
            if (entry.currency?.code) {
                entry.currency.code = entry.currency.code.toUpperCase()
            }
            // when bridge/manteca returns non-usd currency on pending states, it may mirror the usd amount.
            // convert it using current fx rate if it looks unconverted (missing or ~equal to usd amount).
            // see ONRAMP above: a code no provider quotes is not worth asking
            // about, and the mirrored-amount correction has nothing to apply
            if (entry.currency?.code && entry.currency.code !== 'USD' && isQuotableCurrency(entry.currency.code)) {
                const usdNum = Number(usdAmount)
                const hasCurrencyAmount = !!entry.currency.amount
                const currNum = hasCurrencyAmount ? Number(entry.currency.amount) : NaN
                const approximatelyEqual = hasCurrencyAmount && isFinite(currNum) && Math.abs(currNum - usdNum) < 0.01

                if (!hasCurrencyAmount || !isFinite(currNum) || approximatelyEqual) {
                    if (isFinalState(entry)) {
                        // A payout Peanut's FX margin priced is fixed, and the API
                        // sends it in `currency.amount` on every status, so that
                        // row never gets here. A final row with no payout converted
                        // at the provider's own rate with no margin (a send-link
                        // claim, USDT, the margin off), so it reads the raw sell
                        // price, never the margined withdrawal rate (TASK-25700).
                        try {
                            const price = await getCachedCurrencyPrice(entry.currency.code)
                            const converted = Number.isFinite(usdNum) && price?.sell ? usdNum * price.sell : usdNum
                            entry.currency.amount = converted.toString()
                        } catch {
                            // Reported once per provider request by the FX layer, not once per row.
                        }
                    } else {
                        // Unlike ONRAMP, OFFRAMP's `currency.amount` genuinely
                        // has no correct value until the receipt lands — the
                        // mirrored figure isn't an approximation, it's the
                        // crypto leg mislabeled as fiat (off by ~1000x for
                        // ARS/BRL). Blank it rather than pay for a live-rate
                        // lookup on every pending render just to show a
                        // number that reads as converted but isn't;
                        // TransactionCard hides the "≈ CODE" line when the
                        // amount doesn't parse, and `currency.code` is kept
                        // for the bank-account country-flag lookup.
                        entry.currency.amount = ''
                    }
                }
            }
            break
        }
        default: {
            if (entry.amount && !usdAmount) {
                usdAmount = entry.amount.toString()
            }
            tokenSymbol = entry.tokenSymbol
        }
    }
    return {
        ...entry,
        tokenSymbol,
        timestamp: new Date(entry.timestamp),
        cancelledAt: entry.cancelledAt ? new Date(entry.cancelledAt) : undefined,
        extraData: {
            ...extraData,
            link,
            usdAmount,
        },
    }
}

/**
 * Drops the rebuilt claim link from a sent link that is not the viewer's own.
 *
 * A device keeps a link's password after its sender signs out, and the API
 * gives every viewer who is not a participant the sender's side of the receipt
 * (`userRole` SENDER). Without this, the next account on the device could
 * cancel someone else's link, and a cancel pays whoever is signed in. Only the
 * sender's own read carries their user id as the sender (TASK-26228).
 */
export function withOwnSendLinkOnly(entry: HistoryEntry, viewerUserId: string | undefined): HistoryEntry {
    if (entry.extraData?.kind !== 'SEND_LINK' || !entry.extraData.link) return entry
    if (viewerUserId && entry.senderAccount?.identifier === viewerUserId) return entry
    return { ...entry, extraData: { ...entry.extraData, link: undefined } }
}

/**
 * Drops repeats of a history entry the API served on more than one page.
 *
 * `useInfiniteQuery` concatenates pages, so anything the cursor hands back
 * twice renders twice — and the rows are byte-identical, which reads as a
 * double charge. Users have reported exactly that on a PIX payment the ledger
 * had only debited once.
 *
 * The API cursor is over-inclusive on purpose — it is keyed on the later of
 * the two timestamps so that no entry can fall through the crack between
 * pages, and re-serving the boundary row is the price. `openRequestLinks` is
 * re-queried on every page with no exclusion at all, so it repeats too.
 * Deduping where the pages get flattened covers both.
 *
 * It does NOT cover the send-link claim websocket push, which keys the entry
 * by `fullSendLink.pubKey` while the REST row for the same transaction uses
 * the intent id. Those two never collide, so that pair still renders twice
 * until the next refetch — it needs the uuids aligned on the API side.
 *
 * Keeps the FIRST copy. Earlier in the flattened array means closer to page 0,
 * and for both known repeat sources the earlier copy is the better one:
 *   - websocket updates are PREPENDED to page 0, so the freshest copy of an
 *     entry is the first one, not the last. Last-wins let an in-flight page-2
 *     response overwrite a just-pushed COMPLETED row with its stale PENDING
 *     copy, visibly regressing the status.
 *   - request-pot rollups reuse `link.uuid` on every page holding any of that
 *     pot's charges, and each copy only aggregates its own page window. The
 *     page-1 copy carries the most recent charge and the larger total; taking
 *     the later one shrinks the collected amount and moves the row.
 * A page-1 row that was PENDING when fetched and COMPLETED by the time page 2
 * arrives keeps the stale status until the next refetch (30s staleTime). That
 * is not a regression — before this dedupe both rows rendered and the stale
 * one was already among them.
 */
export function dedupeHistoryEntriesByUuid<T extends { uuid: string }>(entries: T[]): T[] {
    const byUuid = new Map<string, T>()
    for (const entry of entries) {
        if (!byUuid.has(entry.uuid)) byUuid.set(entry.uuid, entry)
    }
    return [...byUuid.values()]
}

/** Marker `userName` the backend sends for the onboarding test transaction.
 *  Compared against BACKEND data, never against localized copy, so this is
 *  locale-safe — but it is still a magic string the backend owns. Follow-up:
 *  have the API send an explicit `isTestTransaction` flag and delete this. */
const TEST_TRANSACTION_USER_NAME = 'Enjoy Peanut!'

export const isTestTransaction = (name: string | null | undefined): boolean => name === TEST_TRANSACTION_USER_NAME
