import { ApiErrorCode as WireCode } from '@/constants/api-enums.generated'

/**
 * Mirror of the wire codes peanut-api-ts emits (`src/errors/error-codes.ts`).
 *
 * The codes this app handles, kept by hand for their notes. Each value comes
 * from the generated registry (`ApiErrorCode`, `@/constants/api-enums.generated`),
 * and the `satisfies` ties each key to its value, so a code the API no longer
 * sends fails the typecheck.
 *
 * A code the backend adds but this list omits simply falls through to the
 * message matchers in `friendly-error.utils` — the same behaviour as before the
 * contract existed. That is the intended failure mode: a mismatch is a missing
 * translation, never a crash.
 */
export const API_ERROR_CODES = {
    USER_OP_REVERTED: WireCode.USER_OP_REVERTED,
    /** Bundler REFUSED the signed op at validation — definitive, nothing was
     *  executed. Emitted only by the modern broadcast-first mixed routes; an
     *  unknown/internal/already-known transport outcome never gets it. */
    USER_OP_REJECTED: WireCode.USER_OP_REJECTED,
    INSUFFICIENT_COLLATERAL: WireCode.INSUFFICIENT_COLLATERAL,
    WITHDRAWAL_COOLDOWN_ACTIVE: WireCode.WITHDRAWAL_COOLDOWN_ACTIVE,
    WITHDRAWAL_SIGNATURE_COOLDOWN: WireCode.WITHDRAWAL_SIGNATURE_COOLDOWN,
    WITHDRAWAL_SIGNATURE_EXPIRED: WireCode.WITHDRAWAL_SIGNATURE_EXPIRED,
    /** The passkey signature over a card withdrawal does not verify against the
     *  wallet. Refused before any order and before any send: no money moved, and
     *  a retry signs a new withdrawal. */
    WITHDRAWAL_SIGNATURE_REJECTED: WireCode.WITHDRAWAL_SIGNATURE_REJECTED,
    WITHDRAWAL_SUBMISSION_FAILED: WireCode.WITHDRAWAL_SUBMISSION_FAILED,
    /** A withdrawal for this user was sent and has not settled yet. Do not send
     *  it (or another one) again until it has. */
    WITHDRAWAL_PENDING_CONFIRMATION: WireCode.WITHDRAWAL_PENDING_CONFIRMATION,
    STALE_CARD_APPROVAL: WireCode.STALE_CARD_APPROVAL,
    /** The card permission store refused an approval the chain would refuse:
     *  its enable signature does not verify against the wallet's key at the
     *  live nonce (another passkey, other signed bytes, an unreadable layout,
     *  or a moved nonce). Nothing was stored. */
    CARD_APPROVAL_SIGNATURE_REJECTED: WireCode.CARD_APPROVAL_SIGNATURE_REJECTED,
    /** Rain rotated the controller (or the grant is bound to the old one), on an
     *  attempt with NO financial effect: refused by `/prepare` or by
     *  `verifyRainWithdrawal` before any order/claim/broadcast, or — for
     *  `POST /rain/cards/withdraw/submit` only — after a proven no-effect late
     *  failure (final DB mismatch before send, or an inner userOp receipt that
     *  strictly reported `success === false`) with the controller actually
     *  changed. The one failure the client may recover from in-flow by
     *  re-preparing; never inferred from another code. */
    RAIN_CONTROLLER_CHANGED: WireCode.RAIN_CONTROLLER_CHANGED,
    NO_APPROVED_CARD: WireCode.NO_APPROVED_CARD,
    NO_ACTIVE_CARD: WireCode.NO_ACTIVE_CARD,
    NO_COLLATERAL_CONTRACT: WireCode.NO_COLLATERAL_CONTRACT,
    /** A card cancel waits: the provider holds part of the card balance back for
     *  now (an unused withdrawal signature, or a deposit it has not counted).
     *  Sent with 409 and `retryAfterSec`. */
    CARD_RETURN_BLOCKED: WireCode.CARD_RETURN_BLOCKED,
    /** A card cancel waits: a return went through and part of the card balance
     *  is still in the card. Sent with 409 and `retryAfterSec`. */
    CARD_BALANCE_REMAINS: WireCode.CARD_BALANCE_REMAINS,
    /** The card balance could not be read, so a cancel is refused (502). Unknown
     *  is never an empty card. */
    CARD_BALANCE_UNREADABLE: WireCode.CARD_BALANCE_UNREADABLE,
    CARD_SECRETS_RATE_LIMITED: WireCode.CARD_SECRETS_RATE_LIMITED,
    MANTECA_KYC_REQUIRED: WireCode.MANTECA_KYC_REQUIRED,
    MANTECA_ACCOUNT_REJECTED: WireCode.MANTECA_ACCOUNT_REJECTED,
    /** The pool-lock sender carried an id the provider refuses. The user is
     *  verified, so a KYC prompt is a dead end: support corrects the id on
     *  file. Deterministic, never retried. */
    MANTECA_SENDER_REJECTED: WireCode.MANTECA_SENDER_REJECTED,
    PAYER_BLOCKED: WireCode.PAYER_BLOCKED,
    MERCHANT_BLOCKED: WireCode.MERCHANT_BLOCKED,
    PIX_RESIDENCE_NOT_SUPPORTED: WireCode.PIX_RESIDENCE_NOT_SUPPORTED,
    MANTECA_TEMPORARILY_UNAVAILABLE: WireCode.MANTECA_TEMPORARILY_UNAVAILABLE,
    /** The amount is over what is left of the monthly or yearly Manteca limit. */
    MANTECA_SOURCE_OVER_MONTHLY_CAP: WireCode.MANTECA_SOURCE_OVER_MONTHLY_CAP,
    /** Manteca refused the deposit because the amount requires proof of fund
     *  origin (`BLOCKED_UIF`). Sent with 422 before any money moved; optional
     *  `availableLimit` and `limitCurrency` carry the remaining cap when it
     *  explains the refusal. */
    MANTECA_FUND_ORIGIN_REQUIRED: WireCode.MANTECA_FUND_ORIGIN_REQUIRED,
    /** Manteca refused a bank withdrawal after its USDC arrived: no order
     *  exists and the refund is on record. Sent on the submit's 500; a 500
     *  without one of these says nothing about the order. */
    MANTECA_WITHDRAW_REFUSED_CURRENCY: WireCode.MANTECA_WITHDRAW_REFUSED_CURRENCY,
    MANTECA_WITHDRAW_REFUSED_TAX_ID: WireCode.MANTECA_WITHDRAW_REFUSED_TAX_ID,
    MANTECA_WITHDRAW_REFUSED: WireCode.MANTECA_WITHDRAW_REFUSED,
    /** The provider refused a Manteca deposit or withdrawal for a reason of the
     *  user's account (a document it still needs, a bank account it does not
     *  accept). Sent with 422 before any money moved. Deterministic: a retry
     *  gets the same answer. */
    PROVIDER_REJECTED: WireCode.PROVIDER_REJECTED,
    QR_PAYMENT_CANCELLED: WireCode.QR_PAYMENT_CANCELLED,
    /** The payment destination (e.g. a PIX key) does not exist at the provider. */
    PAYMENT_DESTINATION_NOT_FOUND: WireCode.PAYMENT_DESTINATION_NOT_FOUND,
    TRANSFER_ALREADY_CONFIRMED: WireCode.TRANSFER_ALREADY_CONFIRMED,
    /** A Manteca withdrawal for this signed spend is still confirming (409): it may
     *  still move the money, so nothing is sent again. */
    FUNDING_PENDING_CONFIRMATION: WireCode.FUNDING_PENDING_CONFIRMATION,
    /** Bridge refused a saved bank account: it belongs to an earlier Bridge
     *  customer of the user. The API has switched the account off; the user
     *  adds it again. */
    BANK_ACCOUNT_NOT_USABLE: WireCode.BANK_ACCOUNT_NOT_USABLE,
    BANK_PAYOUT_AMOUNT_REFUSED: WireCode.BANK_PAYOUT_AMOUNT_REFUSED,
    BANK_PAYOUT_ACCOUNT_REFUSED: WireCode.BANK_PAYOUT_ACCOUNT_REFUSED,
    BANK_PAYOUT_REFUSED: WireCode.BANK_PAYOUT_REFUSED,
    CHAIN_INFRA_UNAVAILABLE: WireCode.CHAIN_INFRA_UNAVAILABLE,
    LINK_ALREADY_CLAIMED: WireCode.LINK_ALREADY_CLAIMED,
    BELOW_MIN_BRIDGE_AMOUNT: WireCode.BELOW_MIN_BRIDGE_AMOUNT,
    DEPOSIT_ACCOUNTS_NOT_AVAILABLE: WireCode.DEPOSIT_ACCOUNTS_NOT_AVAILABLE,
    /** The rail is paused for everyone (the API's kill switch, 409): no account opens on it and its
     *  existing accounts are hidden until it reopens. A retry is refused the same way. */
    RAIL_PAUSED: WireCode.RAIL_PAUSED,
    /** The USD payout fee is not the one the review showed. Sent with 409 before
     *  anything is created, with the fee and the bank amount as they are now. */
    FEE_QUOTE_STALE: WireCode.FEE_QUOTE_STALE,
    RATE_QUOTE_STALE: WireCode.RATE_QUOTE_STALE,
    /** POST /charges on a request that is no longer OPEN. Sent with 409. */
    REQUEST_CLOSED: WireCode.REQUEST_CLOSED,
    /** The provider is down, paused or not set up on this deployment (503). Retry later. */
    PROVIDER_UNAVAILABLE: WireCode.PROVIDER_UNAVAILABLE,
    /** A Pix deposit or withdrawal below the provider's minimum. Sent with 400. */
    PIX_MIN_AMOUNT: WireCode.PIX_MIN_AMOUNT,
    /** The backend's route does not serve this operation for this user (the capability route says why). Sent with 403. */
    ROUTE_NOT_AVAILABLE: WireCode.ROUTE_NOT_AVAILABLE,
    /** Manteca no longer serves the user's Pix: their pay route moved to another provider (409). */
    PIX_PROVIDER_MOVED: WireCode.PIX_PROVIDER_MOVED,
    /** The Pix account's monthly limit has no room for this amount. */
    PIX_LIMIT_EXCEEDED: WireCode.PIX_LIMIT_EXCEEDED,
    /** The withdrawal's quote had too little time left for the signature. Nothing moved; try again. */
    PIX_QUOTE_EXPIRED: WireCode.PIX_QUOTE_EXPIRED,
    /** The key's bank is on the provider's payout deny-list. */
    PIX_KEY_BLOCKED: WireCode.PIX_KEY_BLOCKED,
    /** One Pix key lookup per second per user. */
    PIX_KEY_LOOKUP_THROTTLED: WireCode.PIX_KEY_LOOKUP_THROTTLED,
    /** The Pix directory has no such key. Sent with 422 by the withdraw routes, 404 by the key lookup. */
    PIX_KEY_NOT_FOUND: WireCode.PIX_KEY_NOT_FOUND,
    /** A Pix BR Code sent where a key belongs (400): a code is paid from the scanner (`/pix/pay`). */
    PIX_KEY_IS_QR_CODE: WireCode.PIX_KEY_IS_QR_CODE,
    /** A withdrawal sized by the balance would now take more than that balance. Sent with 409; quote again. */
    PIX_QUOTE_CHANGED: WireCode.PIX_QUOTE_CHANGED,
    /** Another Pix withdrawal is still waiting for its signature. */
    WITHDRAWAL_IN_PROGRESS: WireCode.WITHDRAWAL_IN_PROGRESS,
    /** A merchant QR code with its own amount was sent another amount. Sent with 400; review the code's amount. */
    PIX_QR_AMOUNT_FIXED: WireCode.PIX_QR_AMOUNT_FIXED,
    /** A retried QR payment is past its signature: read the payment the refusal names (`intentId`). Sent with 409. */
    PIX_PAYMENT_EXISTS: WireCode.PIX_PAYMENT_EXISTS,
    /** A bank account is still being opened or reopened: the provider has not answered. Sent with 409; the same tap settles it. */
    DEPOSIT_ACCOUNT_CLAIM_IN_FLIGHT: WireCode.DEPOSIT_ACCOUNT_CLAIM_IN_FLIGHT,
} as const satisfies { [Code in WireCode]?: Code }

export type ApiErrorCode = (typeof API_ERROR_CODES)[keyof typeof API_ERROR_CODES]

/**
 * Backend-authored error carrying the API's stable, locale-independent
 * discriminant.
 *
 * `message` stays the backend's English string so Sentry grouping — and any
 * client running against an API that predates the code contract — keeps
 * working unchanged. `code` is what the UI should actually branch on.
 *
 * See peanut-api-ts `src/errors/error-codes.ts` for the emitting side.
 */
export class ApiError extends Error {
    readonly status: number
    readonly code: string | undefined
    /** Seconds until a rate-limited or cooled-down action can be retried, when the backend sent one. */
    readonly retryAfterSec: number | undefined
    /** The backend's machine `reason` beside `code`, when it sent one (e.g. a send-gate refusal). */
    readonly reason: string | undefined
    /** The least amount a refusal names (`minAmount` and `currency` beside `code`), when it names one. */
    readonly minimum: { amount: string; currency: string } | undefined
    /** The remaining limit a refusal names (`availableLimit` and `limitCurrency` beside `code`), when it explains the refusal. */
    readonly limit: { amount: string; currency: string } | undefined
    /** Fund-origin refusal metadata (`allOperationsBlocked`, `canRequestLimitIncrease`, `geo`) on 422 MANTECA_FUND_ORIGIN_REQUIRED. */
    readonly fundOrigin:
        | { allOperationsBlocked: boolean; canRequestLimitIncrease: boolean; geo?: 'AR' | 'BR' }
        | undefined
    /** The payment a refusal names (`PIX_PAYMENT_EXISTS`), to read instead of opening another. */
    readonly intentId: string | undefined

    constructor(
        message: string,
        opts: {
            status: number
            code?: string
            retryAfterSec?: number
            reason?: string
            minimum?: { amount: string; currency: string }
            limit?: { amount: string; currency: string }
            fundOrigin?: { allOperationsBlocked: boolean; canRequestLimitIncrease: boolean; geo?: 'AR' | 'BR' }
            intentId?: string
            cause?: unknown
        }
    ) {
        super(message, { cause: opts.cause })
        this.name = 'ApiError'
        this.status = opts.status
        this.code = opts.code
        this.retryAfterSec = opts.retryAfterSec
        this.reason = opts.reason
        this.minimum = opts.minimum
        this.limit = opts.limit
        this.fundOrigin = opts.fundOrigin
        this.intentId = opts.intentId
    }
}

/**
 * Reads a wire discriminant off any thrown value.
 *
 * Duck-typed rather than `instanceof ApiError` on purpose: services that
 * haven't migrated yet still throw plain `Error`s with a `code` copied off the
 * response body, and errors that crossed a serialization boundary lose their
 * prototype.
 *
 * The returned string MUST be looked up in an allow-list, never used as a
 * translation key directly — plenty of third-party errors carry an unrelated
 * `.code` (ethers uses `NETWORK_ERROR`, `CALL_EXCEPTION`; EIP-1193 wallets use
 * numeric codes like 4001). The `typeof === 'string'` guard drops the numeric
 * family; the allow-list in `friendly-error.utils` drops the rest so they fall
 * through to the message matchers exactly as they do today.
 */
export function wireErrorCode(error: unknown): string | undefined {
    if (!error || typeof error !== 'object') return undefined
    const code = (error as { code?: unknown }).code
    return typeof code === 'string' && code.length > 0 ? code : undefined
}

/**
 * Reads the HTTP status off a thrown value, but ONLY for our own ApiError
 * (matched by name, not instanceof, to survive serialization boundaries).
 * Third-party errors carry unrelated numeric fields (ethers `status`,
 * EIP-1193 codes), so an unguarded read would misclassify them.
 */
export function apiErrorStatus(error: unknown): number | undefined {
    if (!error || typeof error !== 'object') return undefined
    if ((error as { name?: unknown }).name !== 'ApiError') return undefined
    const status = (error as { status?: unknown }).status
    return typeof status === 'number' && Number.isFinite(status) ? status : undefined
}

/**
 * Reads the remaining limit (`{ amount, currency }`) off our own ApiError
 * (name-guarded like `apiErrorStatus`, to survive serialization boundaries).
 */
export function apiErrorLimit(error: unknown): { amount: string; currency: string } | undefined {
    if (!error || typeof error !== 'object') return undefined
    if ((error as { name?: unknown }).name !== 'ApiError') return undefined
    const limit = (error as { limit?: unknown }).limit
    if (!limit || typeof limit !== 'object') return undefined
    const { amount, currency } = limit as { amount?: unknown; currency?: unknown }
    if (typeof amount !== 'string' || !amount.trim() || typeof currency !== 'string' || !currency.trim()) {
        return undefined
    }
    return { amount: amount.trim(), currency: currency.trim() }
}

/**
 * Reads fund-origin refusal metadata (`allOperationsBlocked`, `canRequestLimitIncrease`, `geo`)
 * off our own ApiError (422 MANTECA_FUND_ORIGIN_REQUIRED).
 */
export function apiErrorFundOrigin(
    error: unknown
): { allOperationsBlocked: boolean; canRequestLimitIncrease: boolean; geo?: 'AR' | 'BR' } | undefined {
    if (!error || typeof error !== 'object') return undefined
    if ((error as { name?: unknown }).name !== 'ApiError') return undefined
    const fundOrigin = (error as { fundOrigin?: unknown }).fundOrigin
    if (!fundOrigin || typeof fundOrigin !== 'object') return undefined
    const { allOperationsBlocked, canRequestLimitIncrease, geo } = fundOrigin as {
        allOperationsBlocked?: unknown
        canRequestLimitIncrease?: unknown
        geo?: unknown
    }
    if (typeof allOperationsBlocked !== 'boolean' || typeof canRequestLimitIncrease !== 'boolean') {
        return undefined
    }
    return {
        allOperationsBlocked,
        canRequestLimitIncrease,
        ...(geo === 'AR' || geo === 'BR' ? { geo } : {}),
    }
}

/** Builds an ApiError from a failed Response, best-effort parsing the body for
 *  the backend's `userMessage`/`message`/`code`. Never throws. */
export async function apiErrorFromResponse(response: Response, fallbackMessage: string): Promise<ApiError> {
    let message = fallbackMessage
    let code: string | undefined
    let retryAfterSec: number | undefined
    let minimum: { amount: string; currency: string } | undefined
    let limit: { amount: string; currency: string } | undefined
    let fundOrigin: { allOperationsBlocked: boolean; canRequestLimitIncrease: boolean; geo?: 'AR' | 'BR' } | undefined
    let intentId: string | undefined
    try {
        const body = await response.text()
        const parsed = JSON.parse(body) as {
            userMessage?: unknown
            message?: unknown
            error?: unknown
            code?: unknown
            retryAfterSec?: unknown
            minAmount?: unknown
            currency?: unknown
            availableLimit?: unknown
            limitCurrency?: unknown
            allOperationsBlocked?: unknown
            canRequestLimitIncrease?: unknown
            geo?: unknown
            intentId?: unknown
        }
        // `userMessage` is the copy written for users (the residence refusals,
        // api#1738), so it wins over the developer-facing fields.
        if (typeof parsed.userMessage === 'string' && parsed.userMessage) message = parsed.userMessage
        else if (typeof parsed.message === 'string' && parsed.message) message = parsed.message
        else if (typeof parsed.error === 'string' && parsed.error) message = parsed.error
        if (typeof parsed.code === 'string' && parsed.code) code = parsed.code
        // Older submit routes put the wire discriminant in `error`.
        else if (Object.values(API_ERROR_CODES).some((value) => value === parsed.error)) code = parsed.error as string
        if (
            typeof parsed.retryAfterSec === 'number' &&
            Number.isFinite(parsed.retryAfterSec) &&
            parsed.retryAfterSec > 0
        ) {
            retryAfterSec = parsed.retryAfterSec
        }
        // a minimum refusal names its figure as fields (the Pix routes' PIX_MIN_AMOUNT)
        if (typeof parsed.minAmount === 'string' && parsed.minAmount && typeof parsed.currency === 'string') {
            minimum = { amount: parsed.minAmount, currency: parsed.currency }
        }
        // a fund-origin refusal names the binding remaining limit when it explains the refusal
        if (
            typeof parsed.availableLimit === 'string' &&
            parsed.availableLimit.trim().length > 0 &&
            typeof parsed.limitCurrency === 'string' &&
            parsed.limitCurrency.trim().length > 0
        ) {
            limit = { amount: parsed.availableLimit.trim(), currency: parsed.limitCurrency.trim() }
        }
        if (typeof parsed.allOperationsBlocked === 'boolean' || typeof parsed.canRequestLimitIncrease === 'boolean') {
            fundOrigin = {
                allOperationsBlocked: parsed.allOperationsBlocked === true,
                canRequestLimitIncrease: parsed.canRequestLimitIncrease === true,
                ...(parsed.geo === 'AR' || parsed.geo === 'BR' ? { geo: parsed.geo } : {}),
            }
        }
        if (typeof parsed.intentId === 'string' && parsed.intentId) intentId = parsed.intentId
    } catch {
        // unreadable or non-JSON body — keep the fallback message
    }
    return new ApiError(message, { status: response.status, code, retryAfterSec, minimum, limit, fundOrigin, intentId })
}
