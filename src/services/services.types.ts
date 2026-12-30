import type {
    BridgeKycStatus,
    RequestChargeStatus,
    RequestPaymentStatus,
    SendLinkStatus,
} from '@/constants/api-enums.generated'
import * as peanutInterfaces from '@/interfaces/peanut-sdk-types'
import type { paths } from '@/types/api.generated'

/** A charge or payment status: the timeline mixes both vocabularies. */
export type TStatus = RequestChargeStatus | RequestPaymentStatus

export interface TimelineEntry {
    status: TStatus
    time: string
}

// requests service types
export interface CreateRequestRequest {
    chainId: string
    tokenAmount?: string
    recipientAddress: string
    trackId?: string
    reference?: string
    tokenType: string
    tokenAddress: string
    tokenDecimals: string
    tokenSymbol: string
    /** the requester lets a payer settle this request by bank transfer */
    bankInstructionsShared?: boolean
    /**
     * The amount asked, in a fiat currency. Sent for a non-USD request alone:
     * the API then sets `tokenAmount` (always dollars) at its own rate and
     * ignores the one in this body. A USD request omits it, so it is the same
     * body an API without the field accepts.
     */
    requestedAmount?: { amount: string; currency: string }
    /**
     * One key per user submission. The API answers a resend with the same key
     * with the request it already made. An API without the field drops it.
     */
    idempotencyKey?: string
}

/**
 * The requester's standing bank details for one request, plus the reference a
 * payer must type. Derived from the generated contract rather than restated,
 * so a field the API drops fails the build at every reader.
 */
export type RequestDepositInstructions = Omit<
    paths['/requests/{uuid}/deposit-instructions']['get']['responses'][200]['content']['application/json'],
    'payerAmount'
> & {
    /**
     * The amount to send in this account's currency. Optional here although
     * the contract makes it required: an API that predates the field is still
     * answering during the deploy window, so every reader must handle it
     * missing.
     */
    payerAmount?: RequestPayerAmount
}

/**
 * `GET /requests/:uuid/pay-amounts` — what is left to pay, on every rail the
 * requester can receive on. Derived from the generated contract, so a field the
 * API drops fails the build at every reader.
 */
export type RequestPayAmounts =
    paths['/requests/{uuid}/pay-amounts']['get']['responses'][200]['content']['application/json']

/** One way to pay a request, with the amount in that rail's own currency. */
export type RequestPayRail = RequestPayAmounts['rails'][number]

/** The amount a payer settles on one rail, in that rail's currency. */
export type RequestPayerAmount = RequestPayRail['payerAmount']

/**
 * How much of a request money arriving by bank answered, as the backend
 * decides it: nothing yet, some of it, or the whole request.
 */
export type BankFulfilment = 'none' | 'partial' | 'paid'

export interface TRequestResponse {
    uuid: string
    chainId: string
    recipientAddress: string
    tokenAmount: string
    tokenAddress: string
    tokenDecimals: number
    tokenType: string
    tokenSymbol: string
    trackId: string | null
    reference: string | null
    attachmentUrl: string | null
    createdAt: string
    updatedAt: string
    /**
     * A bank deposit carrying this request's reference answered it. `paidAt`
     * is when it landed and `receivedAmount` is what arrived, which can be
     * less than `tokenAmount` — a part payment leaves the request open.
     *
     * `bankFulfilment` is the backend's own verdict on those two numbers: a
     * transfer loses fees on the way, so the request counts as paid once the
     * net amount is close enough to the amount asked. Read it rather than
     * comparing the amounts here.
     *
     * `payerName` is the name the payer's bank reported on the last transfer.
     * It is on the owner-facing request alone — a payer opening the link never
     * sees who else paid it.
     *
     * Both are optional while the backend that returns them ships.
     */
    paidAt: string | null
    receivedAmount: string | null
    /** CLOSED once paid in full or closed by the requester; a closed request takes no more payments */
    status: 'OPEN' | 'CLOSED'
    bankFulfilment?: BankFulfilment
    payerName?: string | null
    bankInstructionsShared: boolean
    /** the fiat currency the requester asked in; absent or null means USD. `tokenAmount` is always dollars. */
    currency?: string | null
    /** the amount asked, in `currency`; null unless the requester asked in a fiat currency */
    requestedAmount?: string | null
    /** dollars per one unit of `currency` when the request was created */
    requestedFxRate?: string | null
    requestedFxAsOf?: string | null
    charges: ChargeEntry[]
    history: TRequestHistory[]
    recipientAccount: {
        userId: string
        identifier: string
        type: string
        user: {
            username: string
            avatarKey?: string | null
        }
    }
    totalCollectedAmount: number
    /** the requester's app language, for link previews; null when unknown. Absent before peanut-api-ts#2550. */
    initiatorLocale?: string | null
}

export interface ChargeEntry {
    uuid: string
    createdAt: string
    link: string
    chainId: string
    tokenAmount: string
    tokenAddress: string
    tokenDecimals: number
    tokenType: string
    tokenSymbol: string
    updatedAt: string
    payments: Payment[]
    fulfillmentPayment: Payment | null
    timeline: TimelineEntry[]
    requestLink: RequestLink
    /** What the charge has booked, as a decimal ("33"); null before any money arrived. */
    settledAmount?: string | null
    /** The charge's TransactionIntentStatus (PENDING, PROCESSING, COMPLETED…). */
    status?: string
    /** The charge completed short of its own amount; the request stays open for the rest. */
    partialPayment?: boolean
}

export interface RequestLink {
    uuid: string
    recipientAddress: string
    reference: string | null
    attachmentUrl: string | null
    trackId: string | null
    recipientAccount: {
        userId: string
        identifier: string
        type: string
        user: {
            username: string
            avatarKey?: string | null
        }
    }
}

// charges service types
export interface LocalPrice {
    amount: string
    currency: string
}

export interface RequestProps {
    chainId: string
    tokenAmount?: string
    tokenAddress: string
    tokenType: peanutInterfaces.EPeanutLinkType
    tokenSymbol: string
    tokenDecimals: number
    recipientAddress: string
    /**
     * ENS name the payer typed, when they typed one. Recorded on the charge and
     * read at settlement to award the ENS badge. The API takes it on trust —
     * `validateEnsName` at the call sites is the only filter — which is safe
     * only while the badge grants nothing (see peanut-api-ts
     * `acknowledgments/ens-payment-badges.ts` before attaching anything to it).
     */
    recipientEnsName?: string
    requesteeUsername?: string
}

export type TChargeTransactionType = 'REQUEST' | 'DIRECT_SEND' | 'DEPOSIT' | 'WITHDRAW'

export interface CreateChargeRequest {
    /** `no_price` leaves the amount to the requestee of a request to a Peanut user */
    pricing_type: 'fixed_price' | 'no_price'
    /** required with `fixed_price` */
    local_price?: LocalPrice
    baseUrl: string
    requestId?: string
    requestProps?: RequestProps
    attachment?: File
    reference?: string
    transactionType?: TChargeTransactionType
    mimeType?: string
    filename?: string
}

export interface TCharge {
    data: {
        id: string
        code: string
        hosted_url: string
        created_at: string
        status?: string
    }
    warnings: string[]
}

// Payment object in charge details
export interface Payment {
    uuid: string
    chargeUuid: string
    payerTransactionHash: string
    payerChainId: string
    paidTokenAddress: string
    paidAmountInRequestedToken: string | null
    payerAddress: string | null
    fulfillmentTransactionHash: string | null
    status: TStatus
    reason: string | null
    createdAt: string
    verifiedAt: string | null
    payerAccount?: {
        userId: string | null
        identifier: string
        type: string
        user: {
            username: string
            bridgeKycStatus?: string
            avatarKey?: string | null
        } | null
    }
}

// Payment creation response
export interface PaymentCreationResponse {
    uuid: string
    paidTokenAddress: string
    payerChainId: string
    payerTransactionHash: string
    createdAt: string
    requestCharge: {
        uuid: string
        chainId: string
        createdAt: string
        tokenAddress: string
        tokenAmount: string
        tokenDecimals: number
        requestLink: {
            recipientAddress: string
        }
    }
}

export interface TRequestChargeResponse {
    companyCharge?: 'unlock' | 'unlock_refund' | 'deposit_account'
    unlockHoldSupported?: boolean
    externalHold?: boolean
    uuid: string
    createdAt: string
    link: string
    chainId: string
    tokenAmount: string
    tokenAddress: string
    tokenDecimals: number
    tokenType: string
    tokenSymbol: string
    transactionType: TChargeTransactionType
    /**
     * The ledger kind behind the charge, which a receipt is looked up by.
     * `transactionType` folds several kinds into one, so it cannot stand in for
     * this. Absent on an API deployed before it (api#1638).
     */
    intentKind?: string
    updatedAt: string
    payments: Payment[]
    fulfillmentPayment: Payment | null
    currencyCode: string
    currencyAmount: string
    /**
     * The requestee chooses the amount and sets it before paying
     * (`chargesApi.setAmount`). `tokenAmount` and `currencyAmount` are null
     * until then. Absent on an API deployed before it.
     */
    openAmount?: boolean
    timeline: TimelineEntry[]
    /** What the charge has booked, as a decimal ("33"); null before any money arrived. */
    settledAmount?: string | null
    /** The charge's TransactionIntentStatus (PENDING, PROCESSING, COMPLETED…). */
    status?: string
    /** The charge completed short of its own amount; the request stays open for the rest. */
    partialPayment?: boolean
    requestee?: {
        userId: string
        username: string
    }
    /** the requester's app language, for link previews; null when unknown. Absent before peanut-api-ts#2550. */
    initiatorLocale?: string | null
    requestLink: {
        uuid: string
        recipientAddress: string
        reference: string | null
        attachmentUrl: string | null
        trackId: string | null
        recipientAccount: {
            userId: string
            identifier: string
            type: string
            username?: string
            bridgeKycStatus?: string
            user: {
                username: string
                bridgeKycStatus?: string
                avatarKey?: string | null
            }
        }
    }
}

// Event types for the per-request history log (request-creation, claim,
// cashout). Distinct from the unified `/users/history` wire shape — keep
// this namespace separate so the two histories don't collide.
enum ERequestHistoryEventType {
    CLAIM = 'CLAIM',
    REQUEST = 'REQUEST',
    CASHOUT = 'CASHOUT',
}

enum EHistoryUserRole {
    SENDER = 'SENDER',
    RECIPIENT = 'RECIPIENT',
    BOTH = 'BOTH',
}

export type RequestHistoryEventType = `${ERequestHistoryEventType}`
export type HistoryUserRole = `${EHistoryUserRole}`

export type Account = {
    identifier: string
    type: string
    isUser: boolean
    username?: string
}

export type TRequestHistory = {
    uuid: string
    type: RequestHistoryEventType
    timestamp: Date
    amount: string
    txHash: string
    chainId: string
    tokenSymbol: string
    tokenAddress: string
    status: string
    userRole: HistoryUserRole
    senderAccount?: Account
    recipientAccount: Account
}

// offramp service types
export interface TCreateOfframpRequest {
    /** The API answers a resend with the same key with the transfer it already made (see useSubmissionKey). */
    idempotencyKey?: string
    developer_fee?: string
    onBehalfOf?: string
    userId?: string
    /** What leaves the balance, the fee included. */
    amount?: string
    /** What the bank must get, to the cent, in its own currency. Without it the fee comes out of `amount`. */
    bankReceives?: string
    /** USD payouts: the total fee the review showed. The API refuses (409) when it is no longer that. */
    quotedFeeUsd?: string
    source: {
        currency: string
        paymentRail: string
        fromAddress?: string
    }
    destination: {
        currency: string
        paymentRail: string
        externalAccountId: string
        wireMessage?: string
        sepaReference?: string
        achReference?: string
    }
    sendLinkPubKey?: string
    /** Required with sendLinkPubKey: link key signature over guestBankClaimMessage(sendLinkPubKey, destination.externalAccountId). */
    sendLinkSignature?: string
    features?: {
        allowAnyFromAddress?: boolean
    }
    // travel rule: claimer (beneficiary) details for third-party guest claims
    beneficiaryName?: string
    beneficiaryAddress?: {
        street: string
        city: string
        country: string
        state?: string
        postalCode?: string
    }
}

/**
 * GET /bridge/offramp/quote: the USDC a typed bank amount costs at the current
 * rate (`rate` = bank units per 1 USDC, fee included). Derived from the
 * generated contract, so a field the API drops fails the build at every reader.
 */
export type OfframpQuote = paths['/bridge/offramp/quote']['get']['responses'][200]['content']['application/json']

/** GET /bridge/offramp/rail-fees: the USD payout rails and the fee for each. */
export type UsdPayoutRailFees =
    paths['/bridge/offramp/rail-fees']['get']['responses'][200]['content']['application/json']

/** Body of POST /bridge/offramp/create-for-guest. The sender comes from the link, never from here. */
export interface TCreateGuestOfframpRequest {
    /** Must equal the link amount, as a decimal of its token. */
    amount: string
    sendLinkPubKey: string
    /** Link key signature over guestBankClaimMessage(sendLinkPubKey, destination.externalAccountId). */
    signature: string
    source: TCreateOfframpRequest['source']
    destination: TCreateOfframpRequest['destination']
    /** USD payouts: the total fee the review showed. */
    quotedFeeUsd?: string
    /** travel rule: the guest claimer is the beneficiary */
    beneficiaryName: string
    beneficiaryAddress?: TCreateOfframpRequest['beneficiaryAddress']
}

export interface TCreateOfframpResponse {
    transferId: string
    depositInstructions: {
        toAddress: string
        blockchainMemo?: string
    }
    quote: {
        amount_in: string
        amount_out: string
        exchange_rate: string
        total_fee: string
        destination_currency: string
        developer_fee: string
        exchange_fee: string
        subtotal_amount: string
        remaining_prefunded_amount?: string
        gas_fee?: string
        final_amount?: string
        source_tx_hash?: string
        destination_tx_hash?: string
        url?: string
    }
    depositAddress: string
    deposit_chain_id: number
    deposit_token_address: string
}

export type SendLink = {
    pubKey: string
    depositIdx: number
    chainId: string
    contractVersion: string
    textContent?: string
    fileUrl?: string
    status: SendLinkStatus
    /** Machine-readable reason the last claim attempt failed. The optimistic
     *  claim path is answered 202 before the broadcast, so this is the only
     *  thing a poller can read to tell a retryable outage from a dead end. */
    claimFailureCode?: string | null
    /** Stamped on cancel/reclaim — the receipt's cancellation date. */
    cancelledAt?: Date | string | null
    createdAt: Date
    senderAddress: string
    amount: bigint
    tokenAddress: string
    tokenDecimals: number
    tokenSymbol: string
    sender: {
        userId: string
        username: string
        fullName: string
        bridgeKycStatus: string
        avatarKey?: string | null
        accounts: {
            identifier: string
            type: string
        }[]
    } | null
    claim?: {
        amount: string
        txHash: string
        tokenAddress: string
        recipientAddress?: string
        recipient?: {
            userId: string
            username: string
            fullName: string
            bridgeKycStatus: string
            accounts: {
                identifier: string
                type: string
            }[]
        }
    }
    /** Absent post-ledger-collapse: the API no longer selects the `events` relation. */
    events?: {
        timestamp: Date
        status: SendLinkStatus
        reason?: string
    }[]
}

export enum EInviteType {
    DIRECT = 'DIRECT',
    PAYMENT_LINK = 'PAYMENT_LINK',
}

export interface Invite {
    id: string
    type: EInviteType
    createdAt: string
    invitee: {
        bridgeKycStatus: BridgeKycStatus
        username: string
        fullName: string | null
    }
}

export interface TierInfo {
    userId: string
    directPoints: number
    transitivePoints: number
    totalPoints: number
    currentTier: number
    /** null at the top tier: there is no next tier */
    nextTierThreshold: number | null
    pointsToNextTier: number | null
}

/**
 * GET /points/invites, as the API declares it (TASK-24090). Generated from the
 * OpenAPI spec, never hand-written: a hand-written `username: string` hid the
 * null that crashed the rewards screens (TASK-24036).
 */
export type PointsInvitesResponse = paths['/points/invites']['get']['responses'][200]['content']['application/json']
export type PointsInvite = PointsInvitesResponse['invitees'][number]

export enum PointsAction {
    BRIDGE_TRANSFER = 'BRIDGE_TRANSFER',
    MANTECA_TRANSFER = 'MANTECA_TRANSFER',
    MANTECA_QR_PAYMENT = 'MANTECA_QR_PAYMENT',
    P2P_SEND_LINK = 'P2P_SEND_LINK',
    P2P_REQUEST_PAYMENT = 'P2P_REQUEST_PAYMENT',
}

export interface CalculatePointsRequest {
    actionType: PointsAction
    usdAmount: number
    otherUserId?: string
}

// Perks system - Unified interface (all perks are V2 campaigns now)
export interface HistoryEntryPerkReward {
    reason: string
    discountPercentage: number
    originatingTxId?: string
    originatingTxType?: string
    perkName?: string
}

export type RhinoChainType = 'EVM' | 'SOL' | 'TRON'
export interface CreateDepositAddressResponse {
    amountUsd?: string
    holdId?: string
    chainType?: RhinoChainType
    depositAddress: string
    minDepositLimitUsd: number
    maxDepositLimitUsd: number
    supportedChains: string[]
}

export interface DepositAddressStatusResponse {
    status: string
    amount?: number
    txHash?: string
    chainIn?: string
    tokenSymbol?: string
    tokenAmount?: string
}

export type RewardLink = {
    link: string
    assetCode: string
    campaign: {
        id: string
        name: string
    }
}
