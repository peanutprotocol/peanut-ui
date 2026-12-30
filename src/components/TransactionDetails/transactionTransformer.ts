import { type IconStatusType, type StatusType } from '@/components/Global/Badges/Badge'
import {
    type DepositReturnReasonCode,
    type NetworkFeeDetails,
    type TransactionDirection,
    type TransactionType as TransactionCardType,
    type RefundedPayment,
} from '@/components/TransactionDetails/transaction-types'
import { EHistoryUserRole, type HistoryEntry } from '@/hooks/useTransactionHistory'
import type { PixPayoutView, RewardsPaidBackView } from '@/utils/history.utils'
import type { Person } from '@/lib/person/person.types'
import { getInitialsFromName, getChainName, getTokenLogo, getChainLogo } from '@/utils/general.utils'
import { getExplorerUrl, getTransactionExplorerUrl, getTokenDetails } from '@/utils/token.utils'
import type { Address } from 'viem'
import { PEANUT_WALLET_CHAIN } from '@/constants/zerodev.consts'
import { type HistoryEntryPerkReward, type ChargeEntry } from '@/services/services.types'
import { dispatchStrategy, isIntentKind, type IntentKind } from './strategies/registry'
import { TRANSACTION_NAME_KEYS, reaperFailKey, type TransactionNameKey } from './transaction-name-keys'
import { parseWireAmount, senderNoteText } from './transaction-details.utils'
import { networkFeeDetailsForEntry } from './network-fee.utils'
import { pipelineAlert } from '@/utils/pipelineAlerts'
import { formatBankAmount } from '@/utils/currency'
import { pixCodePayable } from '@/features/pix/pixDepositCode'
import { isPixEntry } from '@/components/TransactionDetails/pix-entry'
import { RewardPaybackState } from '@/constants/api-enums.generated'

/** Sender account types that are not a payer's bank account. */
const NON_BANK_SENDER_TYPES: ReadonlySet<string> = new Set(['peanut-wallet', 'evm-address', 'address'])

/** Rain dispute lifecycle status values. Source: Rain dispute.* webhooks. */
export type DisputeStatus = 'pending' | 'inReview' | 'accepted' | 'rejected' | 'canceled' | 'resolvedByMerchant'

const DISPUTE_STATUSES: ReadonlySet<string> = new Set([
    'pending',
    'inReview',
    'accepted',
    'rejected',
    'canceled',
    'resolvedByMerchant',
])

function isDisputeStatus(value: unknown): value is DisputeStatus {
    return typeof value === 'string' && DISPUTE_STATUSES.has(value)
}

// peanut-api-ts `enum TransactionProvider`, as a history row names it (BRIDGE, MANTECA, AVENIA,
// RAIN, ...). The history schema types `extraData.provider` as a plain string, so the app reads a
// string too: a new provider needs no change here, and its legal record comes from the registry
// (`providerIdFor` in provider.utils). Receipts that branch on a provider compare this value for
// positive identity rather than infer it from the absence of other fields.
export type Provider = string

/**
 * @fileoverview maps raw transaction history data from the api/hook to the format needed by ui components.
 */

// Wire-level read of `entry.extraData.kind`. Runtime-guarded against the
// strategy registry's IntentKind union — an unknown kind returns undefined
// (which routes to intentFallback downstream) instead of a silent cast.
function intentKindOf(entry: HistoryEntry): IntentKind | undefined {
    const kind = entry.extraData?.kind
    return isIntentKind(kind) ? kind : undefined
}

/**
 * Should the receipt drawer's `bankAccountDetails` row render for this entry?
 *
 * Fires for any flow whose recipient is a bank account: OFFRAMP (Bridge or
 * Manteca), CRYPTO_WITHDRAW (USDC out, sometimes to an IBAN), and the
 * BANK_SEND_LINK_CLAIM path (an OFFRAMP intent claimed via Peanut sendlink,
 * surfaced via extraData.bridgeFlow). Without the BANK_SEND_LINK_CLAIM lane
 * the IBAN row would disappear and `getBankAccountCountryCode`'s country-by-
 * IBAN fallback would render an EU flag for an ES IBAN.
 */
function shouldPlumbBankAccountDetails(entry: HistoryEntry): boolean {
    const kind = intentKindOf(entry)
    if (kind === 'OFFRAMP' || kind === 'CRYPTO_WITHDRAW') return true
    if (entry.extraData?.bridgeFlow === 'BANK_SEND_LINK_CLAIM' && entry.userRole === EHistoryUserRole.RECIPIENT) {
        return true
    }
    return false
}

// Bank-deposit instructions blob — Bridge ships this verbatim from its
// transfer API (BE: BridgeHistoryFetcher forwards `source_deposit_instructions`).
// Multi-rail union of fields; `AddMoneyBankDetails` reads whichever subset
// matches the rail. Exported so the transformer can cast at the wire
// boundary and the drawer can keep its strict shape.
export interface DrawerDepositInstructions {
    amount: string
    currency: string
    bank_name: string
    /** absent on some rails — Mexican SPEI has none */
    bank_address?: string
    payment_rail: string
    deposit_message: string
    // US format
    bank_account_number?: string
    bank_routing_number?: string
    bank_beneficiary_name?: string
    bank_beneficiary_address?: string
    // European format
    iban?: string
    bic?: string
    account_holder_name?: string
    // UK faster_payments format
    sort_code?: string
    account_number?: string
    // Mexican format (SPEI)
    clabe?: string
}

// Manteca / Bridge offramp receipt block. Manteca populates
// `depositDetails`; Bridge populates the broader fee/amount cluster.
export interface DrawerReceipt {
    depositDetails?: {
        depositAddress: string
        depositAlias: string
    }
    initial_amount?: string
    developer_fee?: string
    exchange_fee?: string
    subtotal_amount?: string
    gas_fee?: string
    final_amount?: string
    exchange_rate?: string
}

export type RewardData = {
    symbol: string
    formatAmount: (amount: number | bigint) => string
    getSymbol: (amount: number | bigint) => string
    avatarUrl: string
}
// Configure reward tokens here
export const REWARD_TOKENS: { [key: string]: RewardData } = {}

/**
 * User-facing copy for reaper-failed rows. Keyed by the failReason string
 * the BE reaper writes (`${kindStr.toLowerCase()}_timeout`).
 *
 * Why per-kind: a generic "Transaction failed" is ambiguous ("did funds
 * move?"). These strings make clear the action never happened — no funds
 * moved, no chain TX exists. Don't show a Cancel button; the row is already
 * terminal.
 */
const REAPER_FAIL_COPY: Record<string, string> = {
    p2p_send_timeout: "Send didn't complete",
    p2p_request_fulfill_timeout: "Payment didn't complete",
    send_link_timeout: "Link didn't complete",
    send_link_claim_timeout: "Claim didn't complete",
    crypto_withdraw_timeout: "Withdrawal didn't complete",
    qr_pay_timeout: "QR payment didn't complete",
    onramp_timeout: "Bank deposit didn't arrive",
    offramp_timeout: "Bank transfer didn't complete",
    refund_timeout: "Refund didn't complete",
}

// One Sentry signal per unknown word per session: the transformer runs on
// every render of every row.
const reportedBridgeStatuses = new Set<string>()
function reportUnknownBridgeStatus(entry: HistoryEntry, status: string | undefined): void {
    const word = status ?? '(none)'
    if (reportedBridgeStatuses.has(word)) return
    reportedBridgeStatuses.add(word)
    pipelineAlert(
        'projection_drift',
        `transactionTransformer: unknown Bridge wire status "${word}"`,
        { entryUuid: entry.uuid, kind: entry.extraData?.kind, status: word },
        'warning'
    )
}

/**
 * Map raw `entry.status` to the drawer's IconStatusType. Two regimes:
 * Bridge/bank rails (AWAITING_FUNDS / FUNDS_RECEIVED / PAYMENT_*) and
 * the rest (NEW/PENDING/COMPLETED/...). SEND_LINK with COMPLETED status
 * stays "pending" until claimed (sender-side).
 */
function mapEntryStatusToUiStatus(entry: HistoryEntry, direction: TransactionDirection): IconStatusType {
    const status = entry.status?.toUpperCase()
    const provider = entry.extraData?.provider
    const isBridgeRails = provider === 'BRIDGE' || entry.extraData?.fulfillmentType === 'bridge'

    if (isBridgeRails) {
        switch (status) {
            case 'AWAITING_FUNDS':
                return 'pending'
            case 'IN_REVIEW':
            case 'FUNDS_RECEIVED':
            case 'PAYMENT_SUBMITTED':
                return 'processing'
            case 'PAYMENT_PROCESSED':
            // The API sends COMPLETED when the intent never stored a Bridge
            // state, which is every deposit-account deposit. Without this case
            // those rows read "Processing" forever after the money is credited.
            case 'COMPLETED':
                return 'completed'
            case 'UNDELIVERABLE':
            case 'RETURNED':
            case 'REFUNDED':
            case 'ERROR':
            case 'FAILED':
            case 'EXPIRED':
                return 'failed'
            case 'CANCELED':
            case 'CANCELLED':
                return 'cancelled'
            default:
                // A word this switch does not know must not read as in-flight
                // when the API already stamped the row as finished.
                reportUnknownBridgeStatus(entry, status)
                if (entry.completedAt) return 'completed'
                if (entry.cancelledAt) return 'cancelled'
                return 'processing'
        }
    }

    switch (status) {
        case 'NEW':
        case 'PENDING':
            return 'pending'
        case 'COMPLETED': {
            // Send links stay 'pending' for the sender side until the link is
            // claimed — the BE's intent.status hits COMPLETED on escrow, but
            // from the sender's UI perspective the link isn't "done" until
            // claimed. `claimedAt` is the claim-state signal: once set, the
            // link resolved and the row is genuinely completed.
            const isUnclaimedSendLinkSender =
                direction !== 'claim_external' && intentKindOf(entry) === 'SEND_LINK' && !entry.claimedAt
            return isUnclaimedSendLinkSender ? 'pending' : 'completed'
        }
        case 'SUCCESSFUL':
        case 'CLAIMED':
        case 'PAID':
        case 'APPROVED':
            return 'completed'
        case 'FAILED':
        case 'ERROR':
        case 'EXPIRED':
            return 'failed'
        case 'CANCELED':
        case 'CANCELLED':
            return 'cancelled'
        case 'REFUNDED':
            return 'refunded'
        case 'OPEN': {
            // Request links forward the raw link status (OPEN|CLOSED). An open
            // request is completed only once the collected total reaches its
            // positive goal (`entry.amount`, decimal USD string — same units as
            // `totalAmountCollected`); partially-collected and goal-less open
            // pots are still awaiting payment. Compared in whole cents so a
            // fully-paid request can't stay pending on float noise.
            const goalCents = Math.round(Number(entry.amount) * 100)
            const collectedCents = Math.round((entry.totalAmountCollected ?? 0) * 100)
            return goalCents > 0 && collectedCents >= goalCents ? 'completed' : 'pending'
        }
        case 'CLOSED':
            // The API stamps `completedAt` only on a request that was paid off.
            // A bank-paid request can close a few cents short in USD, so the
            // collected total cannot decide this.
            if (entry.completedAt) return 'completed'
            // 0 collected → treated as cancelled, not closed
            return entry.totalAmountCollected === 0 ? 'cancelled' : 'closed'
        default: {
            const knownStatuses: StatusType[] = ['completed', 'pending', 'failed', 'cancelled', 'soon', 'processing']
            const lower = entry.status?.toLowerCase()
            return lower && knownStatuses.includes(lower as IconStatusType) ? (lower as IconStatusType) : 'pending'
        }
    }
}

/**
 * Derived display fields — explorer URLs, token/chain icons, reward
 * lookup. Computed from `entry` alone; doesn't read the strategy output.
 */
function computeDerivedFields(entry: HistoryEntry): {
    explorerUrlWithTx: string | undefined
    proofTxHash: string | undefined
    addressExplorerUrl: string | undefined
    tokenDisplayDetails:
        | {
              tokenSymbol: string | undefined
              tokenIconUrl: string | undefined
              chainId: string
              chainName: string | undefined
              chainIconUrl: string | undefined
          }
        | undefined
    rewardData: RewardData | undefined
} {
    // Charge history's top-level hash is the source-side proof. A completed
    // cross-chain withdraw can additionally carry a server-authenticated
    // destination proof from BRIDGE_EXECUTED; only switch when the pair is
    // complete, so pending and partially-deployed API responses stay on the
    // source transaction instead of combining a hash with the wrong chain.
    const kind = intentKindOf(entry)
    const sourceExplorerChainId =
        kind === 'CRYPTO_DEPOSIT' || kind === 'CRYPTO_WITHDRAW' ? PEANUT_WALLET_CHAIN.id.toString() : entry.chainId
    const destinationProof =
        kind === 'CRYPTO_WITHDRAW' &&
        entry.status?.toUpperCase() === 'COMPLETED' &&
        entry.extraData?.destinationTxHash &&
        entry.extraData.destinationChain
            ? {
                  hash: entry.extraData.destinationTxHash,
                  chain: entry.extraData.destinationChain,
              }
            : undefined
    const baseUrl = getExplorerUrl(sourceExplorerChainId)

    let explorerUrlWithTx: string | undefined
    let addressExplorerUrl: string | undefined
    if (baseUrl) {
        if (entry.senderAccount?.identifier) {
            addressExplorerUrl = `${baseUrl}/address/${entry.senderAccount.identifier}`
        }
    }
    const proofHash = destinationProof?.hash ?? entry.txHash
    const proofChain = destinationProof?.chain ?? sourceExplorerChainId
    if (proofHash && proofChain) {
        explorerUrlWithTx = getTransactionExplorerUrl(proofChain, proofHash)
    }

    let tokenDisplayDetails
    if (entry.tokenAddress && entry.chainId) {
        const tokenDetails = getTokenDetails({
            tokenAddress: entry.tokenAddress as Address,
            chainId: entry.chainId,
        })
        const chainName = getChainName(entry.chainId)
        const tokenSymbol = entry.tokenSymbol ?? tokenDetails?.symbol
        tokenDisplayDetails = {
            tokenSymbol,
            tokenIconUrl: tokenSymbol ? getTokenLogo(tokenSymbol) : undefined,
            chainId: entry.chainId,
            chainName,
            chainIconUrl: chainName ? getChainLogo(chainName) : undefined,
        }
    }

    const rewardData = REWARD_TOKENS[entry.tokenAddress?.toLowerCase()]
    return { explorerUrlWithTx, proofTxHash: proofHash, addressExplorerUrl, tokenDisplayDetails, rewardData }
}

/**
 * defines the structure of the data expected by the transaction details drawer component.
 * includes ui-specific fields derived from the original history entry.
 */
export interface TransactionDetails {
    id: string
    direction: TransactionDirection
    userName: string
    /** Catalog key (under `transaction`) when `userName` is an FE-generated
     *  label rather than counterparty data. Render sites localize via
     *  `t(nameKey, nameParams)` and fall back to `userName`. */
    nameKey?: TransactionNameKey
    nameParams?: Record<string, string>
    /** Shown beside `userName` in the drawer title and on the receipt (see
     *  TransactionStrategyOutput.nameDetail). */
    nameDetail?: string
    /** The counterparty is an actual Peanut user (not a raw address, bank
     *  account, or a system copy string like 'Request'/'Recipient'/reaper text).
     *  Authoritative gate for whether the name/avatar can deep-link to a
     *  profile — see hasUserProfile. Optional so hand-built fixtures fail safe
     *  to non-clickable; the transformer always sets it. */
    isPeerActuallyUser?: boolean
    fullName: string
    showFullName?: boolean
    /** The counterparty as a Peanut user (TASK-23756). Null whenever the
     *  counterparty is not a Peanut user, so a render site can pass it straight
     *  through without re-checking `isPeerActuallyUser`. */
    peer?: Person | null
    amount: number | bigint
    /** Raw destination-token amount string from the BE (e.g. "0.000416666"
     *  for a $1 ETH withdraw). Preserves full decimals for receipt rendering;
     *  feed cards still truncate via formatNumberForDisplay. */
    tokenAmount?: string
    currency?: {
        amount: string
        code: string
    }
    currencySymbol?: string
    tokenSymbol?: string
    initials: string
    status?: IconStatusType
    isVerified?: boolean
    haveSentMoneyToUser?: boolean
    date: string | Date
    fee?: number | string
    /** What the bank received after a paid rail's fee, in USD; set only when there was a fee. */
    payoutReceivedUsd?: number
    /** What a crypto withdrawal's recipient received after the network fee, in
     *  USD — the backend's figure. Set only when a fee was charged. */
    recipientReceivesUsd?: number
    memo?: string
    /** Catalog key (under `transaction`) for FE-generated memos (the test
     *  deposit). Render sites prefer `t(memoKey)` over the raw `memo`. */
    memoKey?: 'memoTestDeposit'
    /** Catalog key (under `transaction`) that replaces the row's type label
     *  when the type alone would be wrong — a deposit going back to the payer
     *  is not "Bank deposit". */
    actionLabelKey?: 'type.beingReturned' | 'type.returnedToSender'
    attachmentUrl?: string
    cancelledDate?: string | Date
    txHash?: string
    explorerUrl?: string
    tokenAddress?: string
    extraDataForDrawer?: {
        addressExplorerUrl?: string
        /** Always 'TRANSACTION_INTENT' on the wire — kept as a literal so
         *  the TransactionDetails view model carries the wire `type` field
         *  forward without surprises. */
        originalType: 'TRANSACTION_INTENT'
        originalUserRole: EHistoryUserRole
        /** Canonical TransactionIntentKind (DIRECT_TRANSFER, QR_PAY,
         *  CARD_SPEND_AUTH, …) or the synthetic 'PERK_REWARD'. Drives every
         *  predicate, badge, and row-visibility decision in the drawer.
         *  Pinned to the strategy registry's IntentKind union — adding a new
         *  kind here is a TS-side failure unless the registry knows about it. */
        kind?: IntentKind
        /** TransactionProvider enum value from the BE (peanut-api-ts:
         *  `enum TransactionProvider`). Every wire entry carries this as of
         *  peanut-api-ts#739 — predicates branch on it for positive identity
         *  (e.g. `provider === 'MANTECA'`) instead of inferring from the
         *  presence/absence of other fields. */
        provider?: Provider
        /** Refunds only: what was refunded. Picks the refund's icon. */
        refundOf?: RefundedPayment
        /** Bridge sub-flow discriminator. Only set for `provider === 'BRIDGE'`
         *  entries — separates the four Bridge paths that share an intent kind
         *  (ONRAMP, OFFRAMP, BANK_SEND_LINK_CLAIM, GUEST_DIRECT_SEND). */
        bridgeFlow?: 'ONRAMP' | 'OFFRAMP' | 'BANK_SEND_LINK_CLAIM' | 'GUEST_DIRECT_SEND'
        /** The API serves this entry's receipt page and PDF to anyone with
         *  the link (wire `extraData.publicReceipt`). Read it through
         *  `hasPublicReceipt`: it is the one gate for the receipt link, its
         *  share and the anonymous PDF. */
        publicReceipt?: boolean
        /** The account unlock payment or its refund, seen by the person who paid: the other side is Peanut. */
        isPeanutCharge?: boolean
        /** A Pix deposit whose code can still be paid: the receipt opens it again. */
        pixCodePayable?: boolean
        /** Moved by Pix (`isPixEntry`): the Activity row and the receipt lead with the Pix logo. */
        isPix?: boolean
        /** An Avenia Pix payout's payee: the key, the holder or merchant, the bank and the Pix
         *  transaction ID. Its owner reads raw values; anyone else gets the viewer-safe copy the API
         *  makes. Read it through `pixPayoutRows`. */
        pixPayout?: PixPayoutView
        /** The sender as the API names them to this viewer. For anyone but the owner the API already
         *  applied Show full name; the owner's own views name the sender from the profile instead
         *  (`receiptSenderName`). */
        senderName?: string
        link?: string
        isLinkTransaction?: boolean
        transactionCardType?: TransactionCardType
        rewardData?: RewardData
        fulfillmentType?: 'bridge' | 'wallet'
        bridgeTransferId?: string
        /** The payer's own note on a bank deposit, as their bank sent it.
         *  Undefined for an empty field or a bank placeholder
         *  ("/ROC/NOT PROVIDED") — see senderNoteText. */
        senderReference?: string
        /** A deposit someone else paid into the user's bank details (a
         *  standing deposit account), as opposed to the user's own one-off
         *  bank deposit. */
        isDepositAccountDeposit?: boolean
        /** The payer's name as their bank reported it. Owner-only: the API
         *  withholds it from anyone else. Deposit-account deposits only. */
        payerName?: string
        /** The provider reported the transfer as returned or refunded after
         *  it settled. */
        wasReturned?: boolean
        /** A Pix deposit the provider received and gave back before it
         *  converted it: Returned, but nothing was converted, so the receipt
         *  keeps the estimate row. */
        returnedBeforeConversion?: true
        /** Why the bank sent the deposit back; picks the receipt's reason line. */
        returnReasonCode?: DepositReturnReasonCode
        /** What the sender's bank finds a returned deposit by, and when it was sent back. Owner only. */
        returnReference?: string
        returnedAt?: string
        /** A bank deposit with no credit of its own: a bank's verification
         *  micro-deposit, one under the rail minimum, or one a later deposit's
         *  credit includes. */
        depositKind?: 'verification' | 'below_minimum' | 'added_to_next_deposit'
        /** The exact amount the bank sent ("$0.07", "€0.05"), shown instead
         *  of the converted USD amount on those kinds. */
        depositAmountDisplay?: string
        /** The currency of `depositAmountDisplay` ("EUR"). */
        depositCurrency?: string
        /** `below_minimum` only: the rail minimum, e.g. "€1". */
        minimumAmountDisplay?: string
        /** The reference we sent out on a fiat payout — the user's own text
         *  when they typed one, otherwise the default our payment partner
         *  composed. Owner-only: it never reaches a public receipt. */
        paymentReference?: string
        /** Request rollups: the requester opted in to payment by bank transfer. */
        bankInstructionsShared?: boolean
        /** Request rollups: the amount the requester asked, in `requestCurrency` (decimal string). */
        requestedAmount?: string
        /** Request rollups: the currency the requester asked in. The USD figures stay the money truth. */
        requestCurrency?: string
        avatarUrl?: string
        perkReward?: HistoryEntryPerkReward
        perk?: {
            claimed: boolean
            discountPercentage: number
            amountSponsored?: number
            txHash?: string
            merchantInfo?: {
                promoDescription?: string
            }
            isCapped?: boolean
            campaignCapUsd?: number
            remainingCapUsd?: number
        }
        depositInstructions?: DrawerDepositInstructions
        /**
         * A bank top-up the person started whose money the provider has not received: Bridge's
         * `awaiting_funds` only. A transfer the provider holds (in review, received, submitted) never sets it.
         */
        awaitingTransfer?: boolean
        receipt?: DrawerReceipt
        /** A settled Avenia Pix entry's fees in reais, beside `receipt.exchange_rate` (both or neither). */
        providerFeeBrl?: string
        /** A Bridge EUR deposit's Peanut fee in euros (the EUR deposit fee); absent when none. */
        depositFeeEur?: string
        /** What Rewards paid back on a card or QR payment; absent when none (TASK-25308). */
        rewardsPaidBack?: RewardsPaidBackView
        /** Card-payment specifics — populated for Rain CARD_SPEND / card-refund
         *  entries only. Drives the merchant hero, status timeline, decline
         *  reason, and "Adjusted from $X" settlement note in the drawer. */
        cardPayment?: {
            merchantName: string | null
            merchantCategory: string | null
            merchantCity: string | null
            merchantCountry: string | null
            merchantMcc: string | null
            /** Rain-enriched brand logo URL when their enrichment identified the
             *  merchant. Rendered as the row and receipt avatar (MerchantLogoIcon),
             *  falling back to the generic card icon when null/empty or on a load
             *  error. */
            merchantLogo: string | null
            merchantId: string | null
            localAmount: string | null
            localCurrency: string | null
            /** The whole currency fee inside the amount, as a fraction ('0.013'); absent when there is none. */
            currencyFeePct?: string
            /** Peanut's flat fee in dollars, on top of the amount; absent when none was charged. */
            paymentFeeUsd?: string
            declineReason: string | null
            /** Synthetic category set by the BE. Preferred over the raw
             *  `declineReason` for friendly-copy mapping because Rain returns
             *  `INSUFFICIENT_FUNDS` for both real shortfalls and limit-too-low
             *  cases. Union kept narrow so unknown strings from the wire are
             *  caught by the consumer rather than mis-mapped. */
            declineCategory: 'limit_too_low' | 'insufficient_balance' | 'other' | null
            authAmount: string | null
            settledAmount: string | null
            settlementAdjusted: boolean
            cancellationReason: string | null
            parentRainTxId: string | null
            rainTransactionId: string | null
            isRefund: boolean
            /** Populated when Rain has fired any dispute.* webhook for this
             *  spend. Status drives the drawer's "Disputed: <label>" badge;
             *  evidenceRequestedMessage prompts the user to upload docs. */
            dispute: {
                status: DisputeStatus
                type: string | null
                resolvedAt: string | null
                textEvidence: string | null
                evidenceRequestedMessage: string | null
                chargebackRainTxId: string | null
            } | null
        }
    }
    sourceView?: 'status' | 'history'
    tokenDisplayDetails?: {
        tokenSymbol?: string
        tokenIconUrl?: string
        chainId?: string
        chainName?: string
        chainIconUrl?: string
    }
    networkFeeDetails?: NetworkFeeDetails
    peanutFeeDetails?: {
        amountDisplay: string
    }
    bankAccountDetails?: {
        identifier: string
        type: string
    }
    /** The flag country of a row restored from the device, which has no account number (queryPersistence). */
    savedBankCountryCode?: string
    claimedAt?: string | Date
    createdAt?: string | Date
    completedAt?: string | Date
    points?: number
    isRequestPotLink?: boolean
    requestPotPayments?: ChargeEntry[]
    totalAmountCollected: number
}

/**
 * defines the output structure of the mapping function.
 */
interface MappedTransactionData {
    /** data structured for the transactiondetailsdrawer. */
    transactionDetails: TransactionDetails
    /** the visual type for the transactioncard component. */
    transactionCardType: TransactionCardType
}

/**
 * maps a raw historyentry from the api/hook to the structured data needed by ui components.
 *
 * @param entry the raw history entry object.
 * @param currentuserusername the username of the currently logged-in user.
 * @returns an object containing structured transactiondetails and the transactioncardtype.
 */
export function mapTransactionDataForDrawer(entry: HistoryEntry): MappedTransactionData {
    // initialize variables
    // Pick the per-kind strategy. Post-strategy code below applies status
    // mapping, the reaper-failed override, and derived fields (explorer
    // URL, token logos, initials).
    const out = dispatchStrategy(entry)(entry)
    const direction: TransactionDirection = out.direction
    const transactionCardType: TransactionCardType = out.transactionCardType
    // Role for display strings (the +/- sign, the receipt's "Sent/Received"
    // label). A pre-#1144 BE reports SENDER on negative-amount card auths,
    // but the strategy has already classified the row as a refund credit —
    // trust the strategy verdict so the receipt can't contradict the header.
    const displayUserRole =
        transactionCardType === 'refund' ? EHistoryUserRole.RECIPIENT : (entry.userRole as EHistoryUserRole)
    let nameForDetails = out.nameForDetails
    let nameKey = out.nameKey
    let nameParams = out.nameParams
    let nameDetail = out.nameDetail
    let isPeerActuallyUser = out.isPeerActuallyUser
    const isLinkTx = out.isLinkTx
    let fullName = out.fullName ?? ''
    const showFullName = out.showFullName
    let uiStatus: IconStatusType = out.uiStatus ?? 'pending'
    const strategyOverrodeUiStatus = out.uiStatus !== undefined

    if (!isPeerActuallyUser) {
        isPeerActuallyUser = false
    } else if (entry.recipientAccount?.isUser === false && entry.senderAccount?.isUser === false) {
        isPeerActuallyUser = false
    }

    // Reaper-failed rows (orphaned PENDING intents the BE timed out — see
    // peanut-api-ts/src/ledger/reaper.ts) get user-friendly copy. Without
    // this branch the row renders with whatever userName the kind-switch
    // landed on, which for a P2P_SEND that never confirmed is misleading
    // ("Sent to alice" implies funds moved). The reaper sets
    // metadata.failReason to '${kind}_timeout' before transitioning FAILED;
    // the BE history fetcher surfaces it as `entry.extraData.failReason`.
    const reaperFailReason = entry.extraData?.failReason as string | undefined
    if (entry.status === 'FAILED' && reaperFailReason && reaperFailReason.endsWith('_timeout')) {
        nameForDetails = REAPER_FAIL_COPY[reaperFailReason] ?? 'Transaction did not complete'
        nameKey = reaperFailKey(reaperFailReason)
        nameParams = undefined
        nameDetail = undefined
        isPeerActuallyUser = false
    } else if (entry.status === 'FAILED' && intentKindOf(entry) === 'QR_PAY') {
        // A collateral QR-pay that failed at submit (e.g. the stale-approval 403)
        // has no reaper _timeout reason, but the BE now surfaces it (peanut-api-ts
        // #1146). Render the same neutral "didn't complete" copy instead of the
        // kind-switch's "QR payment to <merchant>", which implies the payment
        // happened. Deliberately does NOT assert charge status — a payment that
        // settles then fails is refunded elsewhere — so "didn't complete" is honest
        // whether or not funds moved; the ledger stays the source of truth for that.
        nameForDetails = 'Failed QR payment attempt'
        nameKey = TRANSACTION_NAME_KEYS.failedQrPayment
        nameParams = undefined
        nameDetail = undefined
        isPeerActuallyUser = false
    }

    // A bank's account-check micro-deposit (TASK-23245). The user needs the
    // exact amount to type into the other app, so the row names it plainly
    // instead of "Bank account". The wire status stays CANCELLED, because the
    // money goes back to the sender and never reaches the balance.
    const wireDepositKind = entry.extraData?.depositKind
    const depositKind =
        direction === 'bank_deposit' &&
        (wireDepositKind === 'verification' ||
            wireDepositKind === 'below_minimum' ||
            wireDepositKind === 'added_to_next_deposit')
            ? wireDepositKind
            : undefined
    if (depositKind === 'verification') {
        nameForDetails = 'Verification deposit'
        nameKey = TRANSACTION_NAME_KEYS.verificationDeposit
        nameParams = undefined
        nameDetail = undefined
    }
    const depositCurrency = entry.extraData?.depositCurrency?.trim().toUpperCase()
    const depositAmountDisplay =
        depositKind && depositCurrency && entry.extraData?.depositAmount
            ? formatBankAmount(entry.extraData.depositAmount, depositCurrency)
            : undefined
    const minimumAmountDisplay =
        depositKind === 'below_minimum' && depositCurrency && entry.extraData?.minimumAmount
            ? formatBankAmount(entry.extraData.minimumAmount, depositCurrency)
            : undefined

    // Strategy uiStatus wins (e.g. SEND_LINK BOTH → 'cancelled'); otherwise
    // map raw entry.status via the shared helper.
    if (!strategyOverrodeUiStatus) uiStatus = mapEntryStatusToUiStatus(entry, direction)
    // The wire status is CANCELLED because the later deposit holds the credit,
    // but the user did get this money (TASK-25496).
    const isAddedToNextDeposit = depositKind === 'added_to_next_deposit'
    if (isAddedToNextDeposit) uiStatus = 'completed'

    // A deposit whose refund is on its way back to the payer. The intent stays
    // non-terminal on purpose, so the status alone reads as an ordinary deposit
    // still in progress — `extraData.refundInFlight` is the only thing that
    // says the money is going the other way (peanut-api-ts `src/db/history.ts`).
    const isDepositBeingReturned = direction === 'bank_deposit' && entry.extraData?.refundInFlight === true
    if (isDepositBeingReturned) uiStatus = 'processing'

    // The return finished: the payer has the money and the intent is terminal.
    // Bridge rails map RETURNED/REFUNDED to 'failed', which tells the user the
    // deposit never worked. It did work, and then the bank sent it back — a
    // different thing to know, and the only one that says what to do next.
    const returnedStatus = entry.status?.toUpperCase()
    // A Pix deposit the provider gave back (Avenia: paid from an account not under the user's CPF)
    // stays FAILED on the wire. `pixReturned` says so to every viewer, the shared receipt included;
    // why (`returnReason`) goes to the owner only. Without the flag the row reads as it did: the
    // status alone never says it was returned.
    const isPixDepositReturned =
        direction === 'bank_deposit' && returnedStatus === 'FAILED' && entry.extraData?.pixReturned === true
    const isDepositReturned =
        isPixDepositReturned ||
        (direction === 'bank_deposit' && (returnedStatus === 'REFUNDED' || returnedStatus === 'RETURNED'))
    if (isDepositReturned) uiStatus = 'refunded'

    // Active dispute trumps the underlying spend's status — a card spend
    // that's been contested isn't really "completed" from the user's POV,
    // even though Rain settled it. Flip the pill to `pending` while the
    // dispute is open. Terminal dispute states (accepted / resolvedByMerchant
    // / rejected / canceled) restore the underlying status: the chargeback
    // for accepted disputes arrives as a separate credit transaction; the
    // others left the original spend standing. Status discrimination beyond
    // the pill lives on the "Disputed: <label>" sub-row.
    const disputeStatus = (entry.extraData?.dispute as { status?: string } | null | undefined)?.status
    if (disputeStatus === 'pending' || disputeStatus === 'inReview') {
        uiStatus = 'pending'
    }

    // An API that states `networkFeeStatus` states the gross. One that predates
    // the field states a v2 withdrawal's net and the fee beside it; add them back
    // as before, so the headline never drops by the fee during a deploy window.
    const preContractFee =
        entry.extraData?.networkFeeStatus === undefined && typeof entry.extraData?.networkFeeUsd === 'number'
            ? entry.extraData.networkFeeUsd
            : 0
    const amount = (entry.extraData?.usdAmount ? parseWireAmount(entry.extraData.usdAmount) : 0) + preContractFee
    // The settled network fee and what the recipient received, both stated by
    // the backend. Only a crypto withdrawal carries them.
    const { networkFeeDetails, recipientReceivesUsd } =
        intentKindOf(entry) === 'CRYPTO_WITHDRAW' ? networkFeeDetailsForEntry(entry.extraData) : {}
    // The one fee shown as its own line: a wire's, which the user picked and
    // saw before confirming (TASK-23054). The bank receives the amount less it.
    const payoutFeeUsd =
        typeof entry.extraData?.payoutFeeUsd === 'number' && entry.extraData.payoutFeeUsd > 0
            ? entry.extraData.payoutFeeUsd
            : undefined
    const usdBankAmount = (currency: HistoryEntry['currency']) => {
        const value = currency?.code?.toUpperCase() === 'USD' ? Number(currency.amount) : Number.NaN
        return Number.isFinite(value) ? value : undefined
    }

    const { explorerUrlWithTx, proofTxHash, addressExplorerUrl, tokenDisplayDetails, rewardData } =
        computeDerivedFields(entry)

    // If full name is empty, set it to same as nameForDetails as fallback
    if (!fullName || fullName === '') {
        fullName = nameForDetails
    }

    // determine which name to use for initials based on showFullName preference
    // if showFullName is false or undefined, use username; otherwise use fullName
    const nameForInitials = showFullName && fullName ? fullName : nameForDetails

    // A deposit into the user's standing bank details. The wire carries no flag
    // for it, so read the shape the API gives it (peanut-api-ts
    // src/db/history.ts, `isDepositAccount`): a Bridge deposit whose sender is
    // the payer's bank account, typed by its rail. Every other Bridge deposit
    // names the user's own wallet ('peanut-wallet') or an on-chain address as
    // the sender. Manteca deposits also carry a bank sender (BANK_CBU), but
    // they are the user's own transfer, so the provider gate is required.
    const isDepositAccountDeposit =
        direction === 'bank_deposit' &&
        entry.extraData?.provider === 'BRIDGE' &&
        entry.senderAccount?.isUser === false &&
        !NON_BANK_SENDER_TYPES.has(entry.senderAccount.type)

    // check if this is a test transaction for adding a memo
    const isTestDeposit =
        intentKindOf(entry) === 'CRYPTO_DEPOSIT' && (String(entry.amount) === '0' || entry.extraData?.usdAmount === '0')

    // build the final transactiondetails object for the ui
    const transactionDetails: TransactionDetails = {
        id: entry.uuid,
        direction: direction,
        userName: nameForDetails,
        nameKey,
        nameParams,
        nameDetail,
        amount,
        tokenAmount: entry.amount,
        fullName,
        showFullName,
        // Read after the reaper / failed-QR overrides above, so a row whose
        // counterparty was rewritten to system copy cannot keep their sticker.
        peer: isPeerActuallyUser ? (out.peer ?? null) : null,
        currency: rewardData ? undefined : entry.currency,
        currencySymbol: `${displayUserRole === EHistoryUserRole.SENDER ? '-' : '+'}$`,
        tokenSymbol: rewardData?.getSymbol(amount) ?? entry.tokenSymbol,
        initials: getInitialsFromName(nameForInitials),
        status: uiStatus,
        isVerified: entry.isVerified && isPeerActuallyUser,
        isPeerActuallyUser,
        // only show verification badge if the other person is a peanut user
        date: new Date(entry.timestamp),
        // Peanut product convention: fees are baked into the displayed exchange
        // rate, never surfaced as a separate line item — with one exception, a
        // wire's flat fee (TASK-23054, Hugo 2026-09-25: "communicate it
        // clearly"). The user chose it on the review screen, so the receipt
        // states it and what the bank received.
        fee: payoutFeeUsd,
        // the backend's own figure (Bridge's final_amount, or its payout helper
        // before then), never a subtraction here
        payoutReceivedUsd: payoutFeeUsd !== undefined ? usdBankAmount(entry.currency) : undefined,
        // A crypto withdrawal's network fee has its own row: it comes out of
        // what the recipient receives, and the receipt states both.
        networkFeeDetails,
        recipientReceivesUsd,
        // memo carries free-form user notes from non-card flows (link memos,
        // request comments). Card spends + Rain refunds suppress this — the
        // merchant name and any decline reason render inside CardPaymentRows
        // in the drawer, so a duplicate "Comment" row is just noise. Backend
        // already sets memo=undefined for card entries, but defend in depth.
        memoKey: isTestDeposit ? 'memoTestDeposit' : undefined,
        actionLabelKey: isDepositReturned
            ? ('type.returnedToSender' as const)
            : isDepositBeingReturned
              ? ('type.beingReturned' as const)
              : undefined,
        memo: (() => {
            if (isTestDeposit) return 'Your peanut wallet is ready to use!'
            const kind = intentKindOf(entry)
            const isCardKind =
                kind === 'CARD_SPEND_AUTH' || kind === 'CARD_SPEND_CLEAR' || kind === 'CARD_AUTH_REVERSAL'
            const isCardEntry = isCardKind || !!entry.extraData?.parentRainTxId
            // the API's memo repeats the row's own title, in English
            if (isCardEntry || entry.extraData?.companyCharge) return undefined
            return entry.memo?.trim()
        })(),
        attachmentUrl: entry.attachmentUrl,
        cancelledDate: entry.cancelledAt,
        // Keep displayed/copied proof and its explorer URL atomic. Completed
        // cross-chain withdrawals use the destination pair; pending and legacy
        // rows keep the source pair.
        txHash: proofTxHash,
        explorerUrl: explorerUrlWithTx,
        tokenDisplayDetails,
        tokenAddress: entry.tokenAddress,
        extraDataForDrawer: {
            addressExplorerUrl,
            originalType: 'TRANSACTION_INTENT',
            originalUserRole: displayUserRole,
            kind: intentKindOf(entry),
            provider: entry.extraData?.provider as Provider | undefined,
            refundOf: out.refundOf,
            bridgeFlow: entry.extraData?.bridgeFlow,
            publicReceipt: entry.extraData?.publicReceipt || undefined,
            isPeanutCharge:
                nameKey === TRANSACTION_NAME_KEYS.accountUnlock ||
                nameKey === TRANSACTION_NAME_KEYS.accountUnlockRefund ||
                undefined,
            pixCodePayable: pixCodePayable(entry.extraData, Date.now()) || undefined,
            isPix: isPixEntry(entry) || undefined,
            pixPayout: entry.extraData?.pixPayout,
            senderName: entry.senderAccount?.fullName || entry.senderAccount?.username || undefined,
            link: entry.extraData?.link,
            isLinkTransaction: isLinkTx,
            transactionCardType,
            rewardData,
            fulfillmentType: entry.extraData?.fulfillmentType,
            bridgeTransferId: entry.extraData?.bridgeTransferId,
            senderReference: senderNoteText(entry.extraData?.senderReference),
            isDepositAccountDeposit: isDepositAccountDeposit || !!depositKind || undefined,
            // The bank sent the money back after it settled, so the
            // conversion happened even though the row reads as failed.
            wasReturned: returnedStatus === 'RETURNED' || returnedStatus === 'REFUNDED' || undefined,
            returnedBeforeConversion: isPixDepositReturned || undefined,
            returnReasonCode: isDepositReturned ? entry.extraData?.returnReason?.code : undefined,
            returnReference: entry.extraData?.returnReference?.trim() || undefined,
            returnedAt: entry.extraData?.returnedAt || undefined,
            payerName:
                isDepositAccountDeposit || depositKind
                    ? entry.extraData?.senderName?.trim() || entry.senderAccount?.fullName?.trim() || undefined
                    : undefined,
            depositKind,
            depositAmountDisplay,
            depositCurrency: depositAmountDisplay ? depositCurrency : undefined,
            minimumAmountDisplay,
            paymentReference: entry.extraData?.paymentReference?.trim() || undefined,
            bankInstructionsShared: entry.extraData?.bankInstructionsShared || undefined,
            requestedAmount: entry.extraData?.requestedAmount || undefined,
            requestCurrency: entry.extraData?.requestCurrency || undefined,
            // Card-payment specifics — populated only for Rain CARD_SPEND /
            // card-refund entries. Drawer reads these to render the merchant
            // hero, status timeline, decline reason, and "Adjusted from $X"
            // settlement note. Backend source: src/transaction-intent/history.ts.
            // Build the cardPayment block for any card-shaped intent (the three
            // canonical card kinds) and for Rain refunds (parentRainTxId set).
            // Earlier we guarded on merchantName presence, but that dropped the
            // block for unknown-merchant spends — losing the de-emphasis-on-
            // failed, decline-reason rows, and merchant-detail Card. The block
            // falls back to "Card payment" downstream when merchantName is null.
            cardPayment:
                intentKindOf(entry) === 'CARD_SPEND_AUTH' ||
                intentKindOf(entry) === 'CARD_SPEND_CLEAR' ||
                intentKindOf(entry) === 'CARD_AUTH_REVERSAL' ||
                entry.extraData?.parentRainTxId
                    ? {
                          merchantName: entry.extraData?.merchantName as string | null,
                          merchantCategory: entry.extraData?.merchantCategory as string | null,
                          merchantCity: entry.extraData?.merchantCity as string | null,
                          merchantCountry: entry.extraData?.merchantCountry as string | null,
                          merchantMcc: entry.extraData?.merchantMcc as string | null,
                          merchantLogo: entry.extraData?.merchantLogo as string | null,
                          merchantId: entry.extraData?.merchantId as string | null,
                          localAmount: entry.extraData?.cardLocalAmount as string | null,
                          localCurrency: entry.extraData?.cardLocalCurrency as string | null,
                          currencyFeePct: entry.extraData?.cardCurrencyFeePct,
                          paymentFeeUsd: entry.extraData?.cardPaymentFeeUsd,
                          declineReason: (entry.extraData?.declineReason as string | null | undefined) ?? null,
                          declineCategory:
                              (entry.extraData?.declineCategory as
                                  | 'limit_too_low'
                                  | 'insufficient_balance'
                                  | 'other'
                                  | null
                                  | undefined) ?? null,
                          authAmount: entry.extraData?.cardAuthAmount as string | null,
                          settledAmount: entry.extraData?.cardSettledAmount as string | null,
                          settlementAdjusted: Boolean(entry.extraData?.settlementAdjusted),
                          cancellationReason: entry.extraData?.cancellationReason as string | null,
                          parentRainTxId: entry.extraData?.parentRainTxId as string | null,
                          rainTransactionId: entry.extraData?.rainTransactionId as string | null,
                          // Reuse the strategy verdict instead of re-deriving the
                          // parentRainTxId/isRefund/negative-amount heuristic here —
                          // a local copy would silently diverge from the strategy
                          // layer as its rules evolve (CodeRabbit #2373).
                          isRefund: transactionCardType === 'refund',
                          // Dispute lifecycle — null when Rain hasn't fired
                          // any dispute.* webhook for this spend.
                          dispute: (() => {
                              const d = entry.extraData?.dispute as Record<string, unknown> | null | undefined
                              if (!d || typeof d !== 'object') return null
                              // Type-guard d.status — any non-DisputeStatus string from
                              // the wire (sandbox drift, schema bump) should drop the
                              // whole block rather than leak through.
                              if (!isDisputeStatus(d.status)) return null
                              return {
                                  status: d.status,
                                  type: (d.type as string | undefined) ?? null,
                                  resolvedAt: (d.resolvedAt as string | undefined) ?? null,
                                  textEvidence: (d.textEvidence as string | undefined) ?? null,
                                  evidenceRequestedMessage: (d.evidenceRequestedMessage as string | undefined) ?? null,
                                  chargebackRainTxId: (d.chargebackRainTxId as string | undefined) ?? null,
                              }
                          })(),
                      }
                    : undefined,
            perkReward: entry.extraData?.perkReward as HistoryEntryPerkReward | undefined,
            perk: entry.extraData?.perk as
                | {
                      claimed: boolean
                      discountPercentage: number
                      amountSponsored?: number
                      txHash?: string
                      merchantInfo?: { promoDescription?: string }
                      isCapped?: boolean
                      campaignCapUsd?: number
                      remainingCapUsd?: number
                  }
                | undefined,
            // Wire-shape boundary: BE writes `Record<string, unknown>` here
            // (BridgeHistoryFetcher forwards the raw API blob unchecked);
            // drawer consumers expect the typed shape. Cast at the boundary.
            depositInstructions:
                (intentKindOf(entry) === 'ONRAMP' && entry.extraData?.provider === 'BRIDGE') ||
                entry.extraData?.fulfillmentType === 'bridge'
                    ? (entry.extraData?.depositInstructions as DrawerDepositInstructions | undefined)
                    : undefined,
            awaitingTransfer:
                intentKindOf(entry) === 'ONRAMP' &&
                entry.extraData?.provider === 'BRIDGE' &&
                entry.status?.toUpperCase() === 'AWAITING_FUNDS' &&
                uiStatus === 'pending',
            receipt: entry.extraData?.receipt as DrawerReceipt | undefined,
            providerFeeBrl: (entry.extraData?.receipt && entry.extraData.providerFeeBrl) || undefined,
            depositFeeEur: entry.extraData?.depositFeeEur || undefined,
            // only a PENDING or PAID payback has rows; the api drops a cancelled one, and any other state reads as none (Kush K5, 7 Dec 2026)
            rewardsPaidBack: Object.values<string>(RewardPaybackState).includes(
                entry.extraData?.rewardsPaidBack?.state ?? ''
            )
                ? entry.extraData?.rewardsPaidBack
                : undefined,
        },
        sourceView: 'history',
        points: entry.points,
        // shouldPlumbBankAccountDetails gates on type/kind/role; also require
        // identifier + type to be present so getBankAccountLabel doesn't crash
        // on rows whose recipientAccount payload is incomplete (seen on
        // mid-flight FIAT_OFFRAMP intents before the BE stamps the account).
        bankAccountDetails:
            shouldPlumbBankAccountDetails(entry) && entry.recipientAccount?.identifier && entry.recipientAccount?.type
                ? {
                      identifier: entry.recipientAccount.identifier,
                      type: entry.recipientAccount.type,
                  }
                : undefined,
        savedBankCountryCode: entry.recipientAccount?.countryCode,
        claimedAt: entry.claimedAt,
        createdAt: entry.createdAt,
        completedAt: isAddedToNextDeposit ? entry.cancelledAt : entry.completedAt,
        haveSentMoneyToUser: entry.extraData?.haveSentMoneyToUser as boolean,
        isRequestPotLink: entry.isRequestLink,
        requestPotPayments: entry.charges,
        totalAmountCollected: entry.totalAmountCollected ?? 0,
    }

    return {
        transactionDetails,
        transactionCardType,
    }
}
