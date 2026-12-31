import { validateNumericResponse } from '@/lib/numeric-response'
/**
 * Rain Card API Service
 *
 * Client-side service for every Rain card endpoint (overview, apply,
 * activate/lock/cancel, reveal, PIN, limits,
 * withdrawals, session-key grant). Uses the browser's JWT cookie directly
 * (via `js-cookie`) — matches the pattern in `services/manteca.ts`.
 */

import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { PEANUT_API_KEY } from '@/constants/general.consts'
import { requestWithStepUp, STEP_UP_HEADER } from './step-up'
import { apiFetch } from '@/utils/api-fetch'
import { getAuthToken } from '@/utils/auth-token'
import { captureSessionFence } from '@/utils/session-fence'
import { isCapacitor } from '@/utils/capacitor'
import type { SignedRainWithdrawal } from '@/hooks/wallet/useSignSpendBundle'
import { API_ERROR_CODES, ApiError } from './api-error'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import type { FeatureReverificationConflict } from '@/app/actions/types/kyc-reverification.types'
import { featureReverificationConflict } from '@/utils/kyc-reverification'
import type { paths } from '@/types/api.generated'
import type { RailStatus, RainCardStatus } from '@/constants/api-enums.generated'
import { parseRainCardFunding } from './rain-card-funding'
import { parseRainCardOverview } from './rain-card-overview'
import { reportApiContractError } from '@/utils/api-contracts'
import type { OfferedStepContext } from '@/utils/offered-step-refusal'
import { pointerFragment } from '@/utils/json-shape'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface RainCardApplicationStatus {
    hasApplication: boolean
    railStatus?: RailStatus
    applicationStatus?: string
    rainUserId?: string
    /** Collateral proxy address. */
    contractAddress?: string
    /** Rain Coordinator (controller) contract — target of `withdrawAsset`.
     *  Served from the backend's validated cache (repaired by
     *  `refreshControllerAddress` after a failed Rain operation), not a live
     *  Rain read per request. Rain rotates it on a controller upgrade, so never
     *  pin a grant to a client-side copy — the grant hook refetches the overview
     *  first. Absent when the backend has none (UI gates on presence; the grant
     *  then reports `no-contracts`). */
    coordinatorAddress?: string
}

export interface RainCardBalance {
    creditLimit: number
    spendingPower: number
    pendingCharges: number
    postedCharges: number
    balanceDue: number
    /** Card top-up money that `spendingPower` does not hold yet. Read it through `inTransitCentsToShow`. Absent from an older API. */
    inTransitToCollateralCents?: number
    /** The wallet balance, in whole cents, in the block that money landed in. */
    inTransitWalletCents?: number
}

/**
 * Managed card funding state from `GET /rain/cards/funding`, taken from the API
 * schema. Peanut's backend keeps a finite allowance for the user's Rain collateral proxy
 * on `walletAddress` under one scoped, approve-only permission the user signs
 * once. The client signs that permission; it never sends an approve UserOp
 * itself.
 *
 * `management.status` is the backend's own statement, confirmed from chain
 * state: `ready` is the only state that means the permission works. The
 * `allowance` is informational and never consent or readiness. `reason` is a
 * machine code, never shown to the user; `scope_retired` means the permission
 * id was spent on this wallet and only internal support can restore it.
 * `management.migration` lists the legacy validations to uninstall.
 */
export type RainCardFunding = paths['/rain/cards/funding']['get']['responses'][200]['content']['application/json']
export type RainFundingManagementStatus = RainCardFunding['management']['status']
export type RainFundingMigration = NonNullable<RainCardFunding['management']['migration']>

/**
 * What a lock or a cancel did about the card balance, in cents (peanut-api-ts
 * `CollateralReturn`). Absent from an API that predates it, and when the card
 * was already in the target status. Hand-written until the OpenAPI snapshot
 * carries the field.
 */
export interface CardCollateralReturn {
    /**
     * `nothing`: none of the balance is the user's to move. `returned`: the
     * signed return went through. `required`: the request carried no return.
     * `waiting`: the provider holds the balance back for now. `failed`: the
     * return did not go through. `unknown`: the balance could not be read.
     */
    state: 'nothing' | 'returned' | 'required' | 'waiting' | 'failed' | 'unknown'
    returnedCents: number
    /** The user's balance still in the card after the request. */
    remainingCents: number
    /** Reserved for pending and posted card payments. It stays in the card. */
    heldCents: number
    /** Refund credit: the card can spend it, nothing can move it. */
    cardCreditCents: number
    retryAfterSec?: number
}
type CardStopExtras = { collateralReturn?: CardCollateralReturn }
type CardLockResponse = paths['/rain/cards/{cardId}/lock']['post']['responses'][200]['content']['application/json'] &
    CardStopExtras
type CardCancelResponse =
    paths['/rain/cards/{cardId}/cancel']['post']['responses'][200]['content']['application/json'] & CardStopExtras
type CardActivateResponse =
    paths['/rain/cards/{cardId}/activate']['post']['responses'][200]['content']['application/json']
export type CardFundingStop = CardLockResponse['fundingStop']

export type SubmitRainFundingGrantInput =
    paths['/rain/cards/funding/grant']['post']['requestBody']['content']['application/json']

/**
 * `fundingMode` is the user's persisted transition for the current wallet,
 * decided by the server only (the app never derives it from anything else),
 * and never goes back to `legacy`. `enrollmentAllowed` is only whether a NEW enrollment is open to
 * this user right now; `managed` with `false` still has to finish.
 */
export type RainFundingAccess =
    paths['/rain/cards/funding/access']['get']['responses'][200]['content']['application/json']

export type EnrollRainFundingInput =
    paths['/rain/cards/funding/enroll']['post']['requestBody']['content']['application/json']

/** Apple or Google refused the card, and the usual wallet row alone would not help (api: rain/card-wallet-state.ts). */
export type RainCardWalletRefusal = NonNullable<
    paths['/rain/cards']['get']['responses']['200']['content']['application/json']['cards'][number]['walletRefusal']
>

export interface RainCardSummary {
    id: string
    rainCardId: string
    last4: string
    expiryMonth: number
    expiryYear: number
    status: RainCardStatus
    network: string
    issuedAt: string
    /** Whether the user has granted the one-time session-key permission
     *  used to submit collateral withdrawals with a single passkey tap — AND
     *  it still targets the coordinator the backend has on record. After a Rain
     *  controller upgrade the backend reports `false` for grants pinned to the
     *  old controller, so the existing prompts (FundingSetupPrompt, the
     *  collateral-only spend preflight) drive a re-grant without any new UI —
     *  a fresh address can NOT retarget an already-signed CallPolicy grant. */
    hasWithdrawApproval: boolean
    /** Whether ANY session-key approval is stored for this card, whatever
     *  controller it targets. `true` with `hasWithdrawApproval: false` means the
     *  grant is OUTDATED (pinned to a rotated controller) — the pre-prepare
     *  spend gate renews it — while `false` means never granted, which a spend
     *  that does not need the approval must not turn into a prompt. Optional:
     *  an older backend omits it, and the gate then falls back to the cached
     *  snapshot's own evidence. Never carries the approval itself. */
    hasStoredWithdrawApproval?: boolean
    /** Absent when the usual wallet row is right. An older backend omits it too. */
    walletRefusal?: RainCardWalletRefusal
}

export interface RainCardOverview {
    status: RainCardApplicationStatus
    balance: RainCardBalance | null
    /** A current owned card verification that the customer can continue. */
    pendingVerification?: paths['/rain/cards']['get']['responses'][200]['content']['application/json']['pendingVerification']
    verificationContext?: paths['/rain/cards']['get']['responses'][200]['content']['application/json']['verificationContext']
    /**
     * `true` when the backend could not read the balance from Rain, so `balance`
     * is a stale cached value or `null` — NOT an authoritative zero. A null
     * balance with this set must never be summed as 0 into the displayed
     * spendable total (that was the $0-balance bug, PEANUT-UI-QD5).
     *
     * Optional so an older/cached API response without the field still parses;
     * absent is treated as "available", matching pre-change behaviour.
     */
    balanceUnavailable?: boolean
    cards: RainCardSummary[]
    /**
     * The /card state the API decides (peanut-api-ts `rain/card-state.ts`). Read it through
     * `servedCardState`. Optional only while an API before peanut-api-ts#2238 can answer.
     */
    cardState?: paths['/rain/cards']['get']['responses'][200]['content']['application/json']['cardState']
}

/**
 * FE-internal spend-flow vocabulary — analytics events and the collateral
 * preflight key on it. The backend chooses the intent kind from the verified
 * destination. Only FIAT_OFFRAMP goes on the wire to distinguish bank
 * withdrawals from QR payments at their shared provider address. Named
 * distinctly from the history renderer's `IntentKind` union in
 * strategies/registry.ts (the inbound wire shape).
 */
export type RainCollateralKind =
    | 'P2P_SEND'
    | 'QR_PAY'
    | 'LINK_CREATE'
    | 'CRYPTO_WITHDRAW'
    | 'FIAT_OFFRAMP'
    | 'FIAT_ONRAMP'
    | 'REQUEST_PAY'
    | 'CARD_SPEND'
    | 'DEPOSIT_EXTERNAL'
    | 'OTHER'

export interface PrepareRainWithdrawalInput {
    unlockHoldId?: string
    /** Rain cents (2dp), as a decimal string. e.g. `"500"` for $5.00.
     *  Convert from USDC wei via `usdcUnitsToRainCents` at the boundary. */
    amount: string
    recipientAddress: string
    directTransfer: boolean
    /** Total user-initiated spend in cents. For mixed strategy this differs from
     *  `amount` (which is only the collateral shortfall). History shows this. */
    totalAmountCents?: string
    /** When this withdrawal pays a Peanut request/charge, the charge uuid.
     *  The backend then uses the charge intent itself as the prep and
     *  completes it on confirm; a follow-up `recordPayment` re-enters the
     *  same trusted-completion path (idempotent). */
    chargeId?: string
    /** The Bridge offramp intent a collateral-only withdrawal funds. The backend
     *  links its collateral record to it, so Activity shows one row. */
    fundsIntentId?: string
    /** Distinguishes bank withdrawals from QR payments at the shared provider
     *  address. Other destinations keep their server-chosen kind. */
    kind?: 'FIAT_OFFRAMP'
}

export interface PrepareRainWithdrawalResponse {
    /** Both mixed Manteca endpoints await broadcast and return USER_OP_REVERTED on a confirmed revert. */
    mixedSpendContract?: string
    /** Short-lived intent id. Must be echoed back to `/submit`. */
    preparationId: string
    coordinatorAddress: string
    collateralProxy: string
    adminAddress: string
    chainId: string
    tokenAddress: string
    /** USDC wei (PEANUT_WALLET_TOKEN_DECIMALS, typically 6dp) — NOT cents.
     *  Rain accepts cents on input but echoes the on-chain wire value here:
     *  it's what the EIP-712 message and `coordinator.withdrawAsset` sign
     *  over, and what /submit broadcasts unchanged. Don't re-convert. */
    amount: string
    recipientAddress: string
    directTransfer: boolean
    adminSalt: string
    adminNonce: string
    executorSignature: string
    executorSalt: string
    expiresAt: number
}

export interface SubmitRainWithdrawalInput {
    unlockHoldId?: string
    /** Coordinator the prep was built against. A classification HINT only: the
     *  server always takes its target, domain and cache from its own record /
     *  Rain, never from this value. It lets an otherwise-rejected older
     *  artifact be recognised as rotation-stale once another request has
     *  already updated the record. */
    preparedCoordinatorAddress?: string
    preparationId: string
    amount: string
    recipientAddress: string
    directTransfer: boolean
    adminSalt: string
    adminNonce: string
    adminSignature: string
    executorSignature: string
    executorSalt: string
    expiresAt: number
}

export interface SubmitRainWithdrawalResponse {
    txHash: string
}

/** `GET /rain/cards/withdraw/status/:preparationId`. No signatures, amounts or PII. */
export interface RainWithdrawalStatus {
    preparationId: string
    state: 'pending' | 'completed' | 'failed' | 'cancelled'
    reason:
        | 'not_submitted'
        | 'submission_held'
        | 'confirming'
        | 'verification_unavailable'
        | 'needs_reconciliation'
        | 'receipt_confirmed'
        | 'reverted'
        | 'rejected'
        | 'not_executed'
        | 'cancelled'
    chainId: string
    /** The transaction on record for this preparation, if any. */
    txHash: string | null
    /** Provider signature expiry (unix seconds). */
    expiresAt: number | null
}

/** `changed` is true only when the stored controller actually moved. */
export interface RefreshRainControllerResponse {
    coordinatorAddress: string
    changed: boolean
}

// ─── Funds-recovery types ────────────────────────────────────────────────────
//
// Recovery is for the deleted-Rain-user case: Rain's balance endpoint stops
// returning the collateral, but the on-chain USDC is still there and Rain's
// signature endpoint still works. The server determines amount + recipient;
// the FE just signs the admin EIP-712 over what the server gives it. See
// peanut-api-ts/src/routes/rain/recover-funds.ts for the contract.

export interface RecoverFundsPreviewResponse {
    collateralProxy: string
    /** The user's own smart-wallet address — the only allowed recipient. */
    recipient: string
    /** Full on-chain USDC balance in token smallest units (6 dp). */
    amountWei: string
    /** Recoverable amount in Rain cents (2 dp). */
    amountCents: string
    /** Wei below one cent — stays in the contract after recovery. */
    dustWei: string
    hasRecoverableCard: boolean
}

export interface PrepareRecoverFundsResponse extends PrepareRainWithdrawalResponse {
    amountCents: string
    dustWei: string
}

// ─── Types for card management endpoints ────────────────────────────────────

export interface RainCardDetailsResponse {
    pan: string
    cvv: string
    expiryMonth: number
    expiryYear: number
    last4: string
    network: string
    /** Registered cardholder name from Rain. Best-effort on the backend, so it
     *  may be absent if the Rain user lookup failed. */
    cardholderName?: string
}

/**
 * MeaWallet push-provisioning credentials + wallet-sheet display data. The
 * cardId/cardSecret pair redeems for real card data at MeaWallet — treat as
 * PAN-equivalent: hold in memory only, hand straight to the native plugin.
 */
export interface RainProvisioningDataResponse {
    cardId: string
    cardSecret: string
    last4: string
    network: string
    cardholderName?: string
    /** Revocable, wallet-scoped credential for Apple Wallet's direct launch. */
    walletAuthorizationToken?: string
    walletAuthorizationExpiresIn?: number
    billingAddress: {
        line1: string
        line2?: string
        city: string
        region: string
        postalCode: string
        countryCode: string
    }
}

export interface RainProvisioningAuthorizationResponse {
    walletAuthorizationToken: string
    walletAuthorizationExpiresIn: number
}

export type RainLimitFrequency = 'perAuthorization' | 'per24HourPeriod' | 'per30DayPeriod' | 'perAllTime'

export interface RainCardLimit {
    amount: number
    frequency: RainLimitFrequency
}

export class RainCardRateLimitError extends Error {
    readonly code = API_ERROR_CODES.CARD_SECRETS_RATE_LIMITED
    constructor(message: string) {
        super(message)
        this.name = 'RainCardRateLimitError'
    }
}

/**
 * Thrown on 425 from `/rain/cards/withdraw/prepare`. Rain enforces a per-user
 * lock on withdrawal signatures: one active sig per user at a time, 5min
 * expiry + ~2min cooldown afterwards. Backend forwards Rain's `retryAfterSec`
 * when it can extract it from the upstream message; absent that, this is
 * thrown with `retryAfterSec === null` and the caller surfaces an inline
 * error string only (no cooldown UI), since we'd be making the number up.
 *
 * Side-effect-free: the global cooldown UI is engaged by `rainRequest` when
 * it constructs this error, NOT by the constructor itself — so logging,
 * Sentry serialization, and tests can build instances without popping UI.
 */
export class RainCooldownError extends Error {
    readonly retryAfterSec: number | null
    /** Wire discriminant — see `friendlyError`. Fixed rather than threaded from
     *  the response because the branch that constructs this is already gated on
     *  the 425 + cooldown path, so the literal is exact. */
    readonly code = API_ERROR_CODES.WITHDRAWAL_COOLDOWN_ACTIVE
    constructor(message: string, retryAfterSec: number | null) {
        super(message)
        this.name = 'RainCooldownError'
        this.retryAfterSec = retryAfterSec
    }
}

export interface RainCooldownEventDetail {
    retryAfterSec: number
    message: string
}

/**
 * Thrown on 409 `{ code: 'STALE_CARD_APPROVAL' }` from
 * `/rain/cards/withdraw/submit`. The user's stored card session-key approval is
 * bound to a deprecated ZeroDev validator that can no longer be sponsored, so
 * the withdrawal can't be broadcast until the user re-enables their card
 * (re-grants the session key, which mints a fresh, sponsorable approval).
 *
 * `rainRequest` also dispatches a `RAIN_STALE_APPROVAL_EVENT` window event when
 * it constructs this error, so the global re-enable modal can surface the
 * recovery CTA on ANY spend path without threading state through the call —
 * same event-driven pattern as the cooldown 425 above.
 *
 * The 409 body's `code` is preserved on the instance (see below) rather than
 * discarded, so `friendlyError` can map it to localized copy.
 */
export class StaleCardApprovalError extends Error {
    /** Wire discriminant — the 409 branch that constructs this is already gated
     *  on `err.code === 'STALE_CARD_APPROVAL'`, so pinning the literal here is
     *  exact and stops the code being discarded in favour of English prose. */
    readonly code = API_ERROR_CODES.STALE_CARD_APPROVAL
    constructor(message: string) {
        super(message)
        this.name = 'StaleCardApprovalError'
    }
}

/** The only path that returns a 409 STALE_CARD_APPROVAL — the withdraw submit.
 *  Gate the branch on it so an unrelated 409 elsewhere stays a generic error. */
const RAIN_WITHDRAW_SUBMIT_PATH = '/rain/cards/withdraw/submit'
/** The grant store refuses (400 STALE_CARD_APPROVAL) an approval that does not
 *  target the coordinator the backend has on record. Typed so the grant
 *  surfaces "try again" copy,
 *  but NO re-enable event: the caller IS the re-enable flow, and re-dispatching
 *  from inside it would reopen the modal on top of itself. */
const RAIN_SESSION_APPROVE_PATH = '/rain/cards/withdraw/session-approve'
/** Window event the global re-enable modal listens for. */
export const RAIN_STALE_APPROVAL_EVENT = 'rain:stale-card-approval'

/** Path that legitimately produces the cooldown 425. Any other 425 from a
 *  Rain endpoint is treated as a generic upstream error — without this gate,
 *  an unrelated 425 (e.g. proxy "Too Early") would pop the cooldown modal on
 *  a totally unrelated screen. */
const RAIN_COOLDOWN_PATH = '/rain/cards/withdraw/prepare'

/** Why the card gate holds the card: the hold screen's step follows it. */
export type CardHoldReason = 'identity-restart' | 'in-review' | 'sent-back' | 'residence-change' | 'unknown'

/**
 * Response shapes for `POST /rain/cards` — apply for a Rain card.
 * - `incomplete`: card-application action is missing data; returned token
 *   opens the card-application Applicant Action.
 * - `main-kyc-required`: main applicant is missing a doc Rain requires
 *   (e.g. SELFIE after liveness was added to the level). Token opens the
 *   WebSDK at the MAIN level so the user supplies just the missing step.
 * - `pending`: application submitted to Rain; wait for webhook to approve.
 * - any other string: existing application in that state (ENABLED / REJECTED / …).
 */
export type ApplyForCardResponse =
    | { status: 'feature-reverification-required'; reverification: FeatureReverificationConflict }
    | { status: 'requires-support'; reason: 'verified-name-missing'; message: string }
    | {
          status: 'incomplete'
          missing?: string[]
          questionnaireComplete?: boolean
          sumsubAccessToken: string
          sumsubLevel?: string
          externalActionId?: string
      }
    | {
          status: 'main-kyc-required'
          missingDocTypes: string[]
          sumsubAccessToken: string
      }
    | {
          status: 'terms-required'
          isUsResident: boolean
          termsVersion: string
      }
    | {
          // Sumsub address country contradicts the ID-document country (or is
          // junk). Show the residence-confirmation screen; re-call with
          // `confirmedResidenceCountry` set to one of `candidates`. Empty
          // `candidates` = neither signal usable → route to support.
          status: 'country-confirmation-required'
          candidates: string[]
          evidence: {
              addressCountry: string | null
              idDocumentCountry: string | null
          }
      }
    | {
          status: 'pending'
          rainUserId?: string
          message?: string
          /** Set only when the card gate holds the card: nothing reached Rain (TASK-24764). */
          holdReason?: CardHoldReason
      }
    | { status: 'pending-identity' }
    | {
          // Residence country is on Rain's prohibited-issuance list —
          // terminal. Render the geo-blocked screen; no retry, no support CTA.
          status: 'geo-blocked'
          /** Set when the cause is not the residence: `document_country_closed`, the passport. */
          reason?: string
          message: string
      }
    | {
          // Smart Paperwork Verification: the card answers (purpose, job, income, spend,
          // phone) are not all in Sumsub yet, or Rain refused the job title
          // (step 'work'). Ask them, then apply again.
          status: 'questions-required'
          step: string
      }
    | {
          // The send gate refused Rain for this user's plan; `reason` is the
          // plan's refusal code (e.g. identity_document_insufficient).
          status: 'provider-not-in-plan'
          reason?: string
          message: string
      }
    | {
          status: string
          rainUserId?: string
          message: string
      }

// ─── Internal request helper ────────────────────────────────────────────────

interface RequestOpts {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH'
    path: string
    body?: unknown
    /** If true, a 429 throws `RainCardRateLimitError` with the server's message. */
    rateLimitSensitive?: boolean
    /** Mirror PCI no-cache intent on the client fetch for secrets endpoints. */
    noStore?: boolean
    /** Override the default 10s fetch timeout (e.g. UserOp submissions). */
    timeoutMs?: number
    /**
     * Prove a fresh WebAuthn assertion alongside the session. Prompts for Face
     * ID unless a proof from the last few minutes is still good.
     */
    stepUp?: boolean
    /** Use an already-cached proof without opening a new ceremony. */
    stepUpToken?: string
    /** Extra request headers (the Smart Paperwork Verification header on the application). */
    headers?: Record<string, string>
    /** The request starts a card step the API offered: see `FetchWithSentryOptions.offeredStep`. */
    offeredStep?: OfferedStepContext
    /**
     * Suppress the GLOBAL cooldown explainer for a 425 (the typed
     * `RainCooldownError` and its telemetry are unchanged). Only the internal
     * controller-recovery re-prepare sets this: it owns the wait itself, and a
     * modal about an attempt the user never made would be the visible failure
     * the recovery exists to avoid.
     */
    suppressCooldownEvent?: boolean
    /**
     * Suppress the GLOBAL re-enable modal for a submit's 409 STALE_CARD_APPROVAL
     * (the typed `StaleCardApprovalError` is unchanged). The card balance return
     * owns that outcome in its own dialog and never re-grants from it.
     */
    suppressStaleApprovalEvent?: boolean
}

async function rainRequest<T>(
    opts: RequestOpts,
    onReverification?: (conflict: FeatureReverificationConflict) => T
): Promise<T> {
    // Auth rides apiFetch: Authorization header on web, the native cookie jar
    // on Capacitor — reading the cookie here would wrongly 401 native, where
    // JS never holds the token.
    if (!isCapacitor() && !getAuthToken()) throw new Error('Authentication required')

    const headers: Record<string, string> = { 'api-key': PEANUT_API_KEY, ...opts.headers }
    if (opts.noStore) headers['Cache-Control'] = 'no-store'

    const send = (proof?: string) =>
        apiFetch(opts.path, {
            method: opts.method,
            headers: proof ? { ...headers, [STEP_UP_HEADER]: proof } : headers,
            body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
            cache: 'no-store',
            timeoutMs: opts.timeoutMs,
            ...(opts.offeredStep && { offeredStep: opts.offeredStep }),
        })
    // An explicit proof comes from a background caller, which must never open a passkey prompt.
    const response = opts.stepUp && !opts.stepUpToken ? await requestWithStepUp(send) : await send(opts.stepUpToken)

    if (response.status === 429 && opts.rateLimitSensitive) {
        const err = await response.json().catch(() => ({}))
        throw new RainCardRateLimitError(err.error || err.message || 'Too many requests')
    }

    if (response.status === 425 && opts.path === RAIN_COOLDOWN_PATH) {
        const err = await response.json().catch(() => ({}))
        // Only engage the cooldown UI when the backend gave us a real
        // retryAfterSec. Absent that we surface the error inline but don't
        // invent a countdown the upstream didn't authorize.
        const retryAfterSec =
            typeof err.retryAfterSec === 'number' && Number.isFinite(err.retryAfterSec) && err.retryAfterSec > 0
                ? err.retryAfterSec
                : null
        const message =
            err.error || err.message || 'A previous withdrawal is still active for this card. Try again shortly.'
        if (typeof window !== 'undefined') {
            // Captured here — the single point every spend path's cooldown 425
            // flows through — so all flows get telemetry, including the
            // retryAfterSec-less shape that shows no cooldown UI at all
            // (the PEANUT-UI-QJ1 blind spot). Flow context comes from
            // PostHog's auto-captured $pathname.
            posthog.capture(ANALYTICS_EVENTS.RAIN_COOLDOWN_HIT, {
                retry_after_sec: retryAfterSec,
                ...(opts.suppressCooldownEvent ? { recovery: true } : {}),
            })
            if (retryAfterSec !== null && !opts.suppressCooldownEvent) {
                window.dispatchEvent(
                    new CustomEvent<RainCooldownEventDetail>('rain:cooldown', {
                        detail: { retryAfterSec, message },
                    })
                )
            }
        }
        throw new RainCooldownError(message, retryAfterSec)
    }

    if (response.status === 409 && opts.path === RAIN_WITHDRAW_SUBMIT_PATH) {
        const err = await response.json().catch(() => ({}))
        // Only the stale-approval discriminant routes to the re-enable flow.
        // Any other 409 on submit (e.g. "Charge already paid") stays generic.
        if (err.code === 'STALE_CARD_APPROVAL') {
            const message =
                err.error ||
                'Your card needs to be re-enabled before you can withdraw. Please re-enable your card and try again.'
            if (typeof window !== 'undefined' && !opts.suppressStaleApprovalEvent) {
                posthog.capture(ANALYTICS_EVENTS.CARD_STALE_APPROVAL_HIT)
                window.dispatchEvent(new CustomEvent(RAIN_STALE_APPROVAL_EVENT))
            }
            throw new StaleCardApprovalError(message)
        }
        throw new ApiError(err.error || err.message || `Request failed: ${response.status}`, {
            status: response.status,
            code: err.code,
        })
    }

    if (response.status === 400 && opts.path === RAIN_SESSION_APPROVE_PATH) {
        const err = await response.json().catch(() => ({}))
        if (err.code === 'STALE_CARD_APPROVAL') {
            throw new StaleCardApprovalError(
                err.error || 'This approval targets an outdated card contract — please re-enable your card.'
            )
        }
        throw new ApiError(err.error || err.message || `Request failed: ${response.status}`, {
            status: response.status,
            code: err.code,
        })
    }

    if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        const reverification = featureReverificationConflict(response.status, err)
        if (reverification && onReverification) return onReverification(reverification)
        throw new ApiError(err.error || err.message || `Request failed: ${response.status}`, {
            status: response.status,
            code: err.code,
            reason: typeof err.reason === 'string' ? err.reason : undefined,
            // A cancel that waits for the card balance says how long.
            retryAfterSec:
                typeof err.retryAfterSec === 'number' && Number.isFinite(err.retryAfterSec) && err.retryAfterSec > 0
                    ? err.retryAfterSec
                    : undefined,
        })
    }

    return validateNumericResponse(await response.json()) as T
}

// ─── Public API ─────────────────────────────────────────────────────────────

export class RainVerificationReverificationError extends Error {
    constructor(readonly reverification: FeatureReverificationConflict) {
        super(reverification.userMessage)
    }
}

export const rainApi = {
    /** Authoritative card-section state: status + balance + cards. */
    getOverview: async (): Promise<RainCardOverview> => {
        // a failed read: the card screens show their load error, the balance keeps the card out of the sum
        const overview = parseRainCardOverview(await rainRequest<unknown>({ method: 'GET', path: '/rain/cards' }))
        if (!overview.ok) {
            reportApiContractError('/rain/cards', 'GET', pointerFragment(overview.pointer), 200)
            throw new Error('The card overview has the wrong shape.')
        }
        return overview.value
    },

    resumeVerification: async (
        owner: string,
        scope: string,
        generation: string,
        signal: AbortSignal
    ): Promise<string> => {
        const fence = captureSessionFence(owner, () => !signal.aborted)
        const response = await apiFetch('/rain/verification/resume', {
            method: 'POST',
            headers: {
                ...kycClientHeaders(),
                'x-kyc-entry-user': owner,
                'x-kyc-entry-scope': scope,
            } satisfies paths['/rain/verification/resume']['post']['parameters']['header'],
            body: JSON.stringify({
                generation,
            } satisfies paths['/rain/verification/resume']['post']['requestBody']['content']['application/json']),
            signal,
            beforeDispatch: fence.current,
            cache: 'no-store',
            timeoutMs: 10_000,
            callerReportsFailures: true,
            redactTelemetry: true,
            offeredStep: { step: 'card_verification', family: 'rain', follows: ['entry'] },
        })
        const body: unknown = await response.json().catch(() => null)
        if (!response.ok) {
            const reverification = featureReverificationConflict(response.status, body)
            if (reverification) throw new RainVerificationReverificationError(reverification)
            throw new Error('Card verification unavailable')
        }
        const token = body && typeof body === 'object' && 'token' in body ? body.token : undefined
        if (typeof token !== 'string' || !token.trim()) throw new Error('Card verification unavailable')
        return token
    },

    /**
     * Managed funding config + backend-confirmed status. The backend owns the
     * chain/token/spender addresses, the signed ceiling and the terms text;
     * a 409 means the wallet does not match or Rain has no usable collateral
     * proxy on the configured chain.
     */
    getCardFunding: async (): Promise<RainCardFunding> => {
        // a failed read: the funding state stays unknown, and an unknown state signs nothing
        const funding = parseRainCardFunding(
            await rainRequest<unknown>({ method: 'GET', path: '/rain/cards/funding', noStore: true })
        )
        if (!funding.ok) {
            reportApiContractError('/rain/cards/funding', 'GET', pointerFragment(funding.pointer), 200)
            throw new Error('The card funding state has the wrong shape.')
        }
        return funding.value
    },

    /**
     * The server's funding decision for this account. A 503 means the state
     * could not be read: callers treat it as unknown and sign nothing.
     */
    getFundingAccess: async (): Promise<RainFundingAccess> => {
        return rainRequest<RainFundingAccess>({ method: 'GET', path: '/rain/cards/funding/access', noStore: true })
    },

    /**
     * Record the user's accepted funding consent for their current wallet.
     * Idempotent once admitted; refused (403) when new enrollment is not open.
     * It signs nothing and must come before any old permission is retired.
     */
    enrollFunding: async (input: EnrollRainFundingInput): Promise<RainFundingAccess> => {
        return rainRequest<RainFundingAccess>({
            method: 'POST',
            path: '/rain/cards/funding/enroll',
            body: input,
            offeredStep: { step: 'card_funding', family: 'rain' },
        })
    },

    /**
     * Hand the backend the one signed permission plus the user's explicit
     * consent. The backend enables it and sets the first finite allowance; the
     * answer is the funding state, `pending` until the chain confirms.
     */
    submitFundingGrant: async (input: SubmitRainFundingGrantInput): Promise<RainCardFunding> => {
        return rainRequest<RainCardFunding>({
            method: 'POST',
            path: '/rain/cards/funding/grant',
            body: input,
            offeredStep: { step: 'card_funding', family: 'rain' },
            timeoutMs: 30_000,
        })
    },

    /**
     * Shared session-key address the frontend needs to scope the permission
     * grant to. Backend holds the private key; frontend only needs the
     * address.
     */
    getSessionKeyAddress: async (): Promise<{ address: string }> => {
        return rainRequest<{ address: string }>({ method: 'GET', path: '/rain/cards/session-key-address' })
    },

    /**
     * Persist the serialized ZeroDev permission on the user's card so the
     * backend can submit session-key UserOps for collateral withdrawals.
     *
     * No step-up: the payload is itself a fresh passkey signature (the grant
     * ceremony's enable sig) — an extra assertion here just doubles the
     * fingerprint prompts on the grant flow.
     */
    submitWithdrawSessionApproval: async (input: { serializedApproval: string }): Promise<void> => {
        await rainRequest<{ ok: boolean }>({
            method: 'POST',
            path: '/rain/cards/withdraw/session-approve',
            body: input,
        })
    },

    /**
     * Stage a Rain V2 withdrawal: backend fetches Rain's executor signature,
     * reads the current adminNonce from the collateral proxy, and persists a
     * short-lived prep record. Caller then signs the admin EIP-712 payload.
     *
     * No step-up: a prep is inert until the passkey produces the admin
     * EIP-712 signature that follows it, so the flow proves user presence on
     * its own. Step-up here made every collateral-funded send cost three
     * fingerprint prompts instead of two (the 2026-07 triple-prompt reports).
     */
    prepareWithdrawal: async (
        input: PrepareRainWithdrawalInput,
        opts?: { suppressCooldownEvent?: boolean }
    ): Promise<PrepareRainWithdrawalResponse> => {
        return rainRequest<PrepareRainWithdrawalResponse>({
            method: 'POST',
            path: '/rain/cards/withdraw/prepare',
            body: input,
            suppressCooldownEvent: opts?.suppressCooldownEvent,
        })
    },

    /**
     * Submit a prepared withdrawal with the user's admin signature. Backend
     * verifies via ERC-1271 against the user's kernel and broadcasts the
     * coordinator call through the shared admin relayer.
     *
     * `/submit` is SYNCHRONOUS: it broadcasts AND awaits on-chain confirmation
     * (`waitForUserOperationReceipt` + `confirmIntentByTxHash`) before
     * responding, and for a request/charge it settles the charge in the same
     * call. That round-trip routinely exceeds the default 10s fetch budget, so
     * pass 120s — the same budget the verified-withdrawal path already uses for
     * this exact reason (see line ~525). With the 10s default the FE aborts
     * while the tx still lands + the charge settles: the user sees an error on a
     * payment that actually succeeded, retries, and double-sends. (#2245 routed
     * request payments through this path for the first time → the regression.)
     */
    submitWithdrawal: async (
        input: SubmitRainWithdrawalInput,
        opts?: { suppressStaleApprovalEvent?: boolean }
    ): Promise<SubmitRainWithdrawalResponse> => {
        return rainRequest<SubmitRainWithdrawalResponse>({
            method: 'POST',
            path: '/rain/cards/withdraw/submit',
            body: input,
            timeoutMs: 120_000,
            suppressStaleApprovalEvent: opts?.suppressStaleApprovalEvent,
        })
    },

    /**
     * Ask the backend to re-read Rain's contracts and re-persist the cached
     * controller. Cache-only (no signing, no money, no grant), rate-limited to
     * 10/min — so call it on a FAILED Rain leg only, never on success.
     */
    refreshControllerAddress: async (): Promise<RefreshRainControllerResponse> => {
        return rainRequest<RefreshRainControllerResponse>({
            method: 'POST',
            path: '/rain/cards/controller/refresh',
            // Always send an object — see cancelCard on the empty-body rule.
            body: {},
        })
    },

    /**
     * Read-only preview of what would be recovered: on-chain USDC balance
     * and the user's smart-wallet recipient. Backed by GET /rain/cards/recover-funds/preview — no side
     * effects, so safe to call on page mount and on refresh.
     */
    getRecoverFundsPreview: async (): Promise<RecoverFundsPreviewResponse> => {
        return rainRequest<RecoverFundsPreviewResponse>({
            method: 'GET',
            path: '/rain/cards/recover-funds/preview',
            noStore: true,
        })
    },

    /**
     * Side-effectful: reads on-chain balance, fetches Rain's executor signature for the FULL cent-aligned
     * amount payable to the user's smart wallet, creates a TransactionIntent.
     * Returns the prepared payload the caller signs with their kernel and
     * submits to /rain/cards/withdraw/submit (unchanged).
     *
     * Empty body on purpose — amount and recipient are server-locked.
     */
    prepareRecoverFunds: async (): Promise<PrepareRecoverFundsResponse> => {
        return rainRequest<PrepareRecoverFundsResponse>({
            method: 'POST',
            path: '/rain/cards/recover-funds/prepare',
            body: {},
        })
    },

    /**
     * Stamp a client-submitted mixed-strategy UserOp with its on-chain tx
     * hash so the Rain collateral webhook can reconcile against the right
     * intent. Non-fatal on failure.
     */
    stampWithdrawal: async (
        input: { preparationId: string; txHash: string },
        opts: {
            /** Rethrow instead of logging: the caller keeps the hash and stamps again. */
            throwOnError?: boolean
        } = {}
    ): Promise<void> => {
        try {
            await rainRequest<{ ok: boolean }>({
                method: 'POST',
                path: '/rain/cards/withdraw/stamp',
                body: input,
            })
        } catch (e) {
            if (opts.throwOnError) throw e
            // Non-fatal: intent stays PENDING until expiry, no history
            // categorization until then. Log loudly but don't block the user.
            console.warn('[rainApi.stampWithdrawal] failed:', (e as Error).message)
        }
    },

    /**
     * Status of one of the user's own withdrawal preparations. `pending` never
     * means nothing moved; `completed` is receipt-backed. A failed read throws
     * and is never a terminal state.
     */
    getWithdrawalStatus: async (preparationId: string): Promise<RainWithdrawalStatus> => {
        return rainRequest<RainWithdrawalStatus>({
            method: 'GET',
            path: `/rain/cards/withdraw/status/${encodeURIComponent(preparationId)}`,
            noStore: true,
        })
    },

    /**
     * Best-effort back-out for an unused preparation (TASK-21815). Fire and
     * forget on flow abandonment — the backend refuses while the Rain
     * signature could still execute (409) and the 30-min TTL sweep is the
     * guaranteed cleanup, so every failure mode here is safe to swallow.
     */
    cancelPreparation: async (
        preparationId: string,
        opts: {
            /** Rethrow instead of logging: the caller treats only a 2xx as a verified cancel. */
            throwOnError?: boolean
        } = {}
    ): Promise<void> => {
        try {
            await rainRequest<{ ok: boolean }>({
                method: 'POST',
                path: '/rain/cards/withdraw/prepare/cancel',
                body: { preparationId },
            })
        } catch (e) {
            if (opts.throwOnError) throw e
            console.warn('[rainApi.cancelPreparation] failed (non-fatal):', (e as Error).message)
        }
    },

    /**
     * Apply for a Rain card. Response can be:
     *  - `incomplete` → user must complete the Sumsub card-application
     *    Applicant Action. The token to open it is included.
     *  - `terms-required` → backend is ready to submit but needs explicit
     *    consent; re-call with `termsAccepted: true` to proceed.
     *  - `country-confirmation-required` → conflicting residence evidence;
     *    show the confirmation screen and re-call with
     *    `confirmedResidenceCountry` set to the user's pick.
     *  - `pending` / `ENABLED` / other → application submitted or already
     *    in-flight. Frontend should refetch overview and let the state
     *    machine route.
     */
    applyForCard: async (
        opts: {
            termsAccepted?: boolean
            confirmedResidenceCountry?: string
            /** Legacy re-issue only: the card permission signed right before the
             *  application, for a user whose collateral contracts already exist. */
            serializedApproval?: string
        } = {}
    ): Promise<ApplyForCardResponse> => {
        const body: Record<string, unknown> = { termsAccepted: opts.termsAccepted === true }
        if (opts.confirmedResidenceCountry) body.confirmedResidenceCountry = opts.confirmedResidenceCountry
        if (opts.serializedApproval) body.serializedApproval = opts.serializedApproval
        try {
            return await rainRequest<ApplyForCardResponse>(
                {
                    method: 'POST',
                    path: '/rain/cards',
                    body,
                    headers: kycClientHeaders(),
                    offeredStep: {
                        step: 'card_apply',
                        family: 'rain',
                        follows: ['entry', 'pending-residence-blocked'],
                    },
                    // The first-time-application path runs 7 sequential Sumsub calls, a
                    // deliberate 2.5s readiness sleep, the Rain createApplication call,
                    // and an optional inline issueCard — routinely 7-13s. The default
                    // 10s fetch timeout clips that tail, aborting client-side while the
                    // backend completes (user sees a false failure on a card that was
                    // actually submitted). Give this one call generous headroom.
                    timeoutMs: 60_000,
                },
                (reverification) => ({ status: 'feature-reverification-required', reverification })
            )
        } catch (e) {
            // A residence denial is an HTTP 403, so normalize its stable code into the success union.
            if (e instanceof ApiError && e.code === 'geo-blocked') {
                return { status: e.code, ...(e.reason ? { reason: e.reason } : {}), message: e.message }
            }
            if (e instanceof ApiError && e.code === 'verified-name-missing') {
                return { status: 'requires-support', reason: 'verified-name-missing', message: e.message }
            }
            if (e instanceof ApiError && e.code === 'provider-not-in-plan') {
                return { status: e.code, ...(e.reason ? { reason: e.reason } : {}), message: e.message }
            }
            throw e
        }
    },

    /**
     * Cheap polling endpoint for the post-Sumsub WebSDK-close window.
     *
     * `applyForCard` is a heavy call — each invocation does `moveToLevel` +
     * `getApplicant` + `getQuestionnaireAnswers` against Sumsub's API. Polling
     * it every second for 15s during the async-review race adds up to ~75
     * Sumsub round-trips per stuck user. This endpoint reads a single
     * webhook-stamped flag from our DB instead, so it's safe to poll at high
     * frequency without burning Sumsub rate budget.
     */
    getCardApplyReadiness: async (): Promise<{
        ready: boolean
        hasApplication: boolean
        readyAt?: string
    }> => {
        return rainRequest<{ ready: boolean; hasApplication: boolean; readyAt?: string }>({
            method: 'GET',
            path: '/rain/cards/readiness',
            // The caller polls this on a 30s budget it only re-checks BETWEEN
            // requests, so an unbounded request stretches the post-Sumsub
            // "Setting up your card…" screen well past it (the default budget
            // is 20s, and idempotent GETs get a silent retry on top). A single
            // webhook-stamped flag read has no business taking longer.
            timeoutMs: 8_000,
        })
    },

    /**
     * Activate a card (from locked or not-activated). `fundingStop` says whether
     * the wallet payment stop this card's lock created was lifted (`resumed`) or
     * is still in force (`kept`).
     */
    activateCard: async (cardId: string): Promise<CardActivateResponse> =>
        rainRequest<CardActivateResponse>({
            method: 'POST',
            path: `/rain/cards/${cardId}/activate`,
        }),

    /**
     * Lock an active card. `verifiedWithdrawal` is the signed return of the card
     * balance to the user's smart wallet; the backend runs it before the lock.
     * The lock is never refused for the return: the card locks with or without
     * it, and `collateralReturn` says what is still in the card. An API that
     * predates `collateralReturn` answers 400 or 409 instead. Idempotent on an
     * already locked card.
     */
    lockCard: async (cardId: string, verifiedWithdrawal?: SignedRainWithdrawal): Promise<CardLockResponse> =>
        rainRequest<CardLockResponse>({
            method: 'POST',
            path: `/rain/cards/${cardId}/lock`,
            body: verifiedWithdrawal ? { verifiedWithdrawal } : {},
            // Withdrawal path includes a UserOp wait — extend past the 10s default.
            timeoutMs: verifiedWithdrawal ? 120_000 : undefined,
        }),

    /**
     * Cancel a card. `verifiedWithdrawal` is the signed return of the card
     * balance to the user's smart wallet; the backend runs it before the
     * cancel, since a canceled card's balance is out of reach. A cancel waits
     * until that balance is back: 400 without the signed return, 409
     * `CARD_RETURN_BLOCKED` or `CARD_BALANCE_REMAINS` with `retryAfterSec`, 502
     * `CARD_BALANCE_UNREADABLE`. What is reserved for pending payments stays in
     * the card and blocks nothing (`collateralReturn.heldCents`).
     * Optional feedback persisted on RainCard.cancellationReason.
     */
    cancelCard: async (
        cardId: string,
        opts?: { feedback?: string; verifiedWithdrawal?: SignedRainWithdrawal }
    ): Promise<CardCancelResponse> => {
        const body: Record<string, unknown> = {}
        if (opts?.feedback) body.feedback = opts.feedback
        if (opts?.verifiedWithdrawal) body.verifiedWithdrawal = opts.verifiedWithdrawal
        return rainRequest<CardCancelResponse>({
            method: 'POST',
            path: `/rain/cards/${cardId}/cancel`,
            // Always send an object — Fastify's schema validator rejects a
            // missing body against `Type.Optional(Type.Object(...))` when the
            // request has no Content-Type, producing "body must be object".
            body,
            // Withdrawal path includes a UserOp wait — extend past the 10s default.
            timeoutMs: opts?.verifiedWithdrawal ? 120_000 : undefined,
        })
    },

    /** Reveal a card's PAN/CVV/expiry. Throws RainCardRateLimitError on 429. */
    getCardDetails: async (cardId: string): Promise<RainCardDetailsResponse> => {
        return rainRequest<RainCardDetailsResponse>({
            method: 'GET',
            path: `/rain/cards/${cardId}/details`,
            stepUp: true,
            rateLimitSensitive: true,
            noStore: true,
        })
    },

    /**
     * MeaWallet credentials for native Apple/Google Pay push provisioning.
     * 409 CARD_PROVISIONING_BILLING_MISSING when the card can't be tokenized
     * yet (no billing address). Throws RainCardRateLimitError on 429.
     */
    getProvisioningData: async (cardId: string, wallet: 'apple' | 'google'): Promise<RainProvisioningDataResponse> => {
        return rainRequest<RainProvisioningDataResponse>({
            method: 'POST',
            path: `/rain/cards/${cardId}/provisioning-data`,
            body: { wallet },
            stepUp: true,
            rateLimitSensitive: true,
            noStore: true,
        })
    },

    /** Mint the card-scoped Wallet credential without returning card secrets. */
    getProvisioningAuthorization: async (
        cardId: string,
        wallet: 'apple' | 'google',
        options?: { stepUpToken?: string }
    ): Promise<RainProvisioningAuthorizationResponse> => {
        return rainRequest<RainProvisioningAuthorizationResponse>({
            method: 'POST',
            path: `/rain/cards/${cardId}/provisioning-authorization`,
            body: { wallet },
            stepUp: true,
            stepUpToken: options?.stepUpToken,
            rateLimitSensitive: true,
            noStore: true,
        })
    },

    /** Read the current spending limits (per-txn / 24h / 30d / all-time) from Rain. */
    getCardLimits: async (cardId: string): Promise<RainCardLimit[]> => {
        const { limits } = await rainRequest<{ limits: RainCardLimit[] }>({
            method: 'GET',
            path: `/rain/cards/${cardId}/limits`,
        })
        return limits
    },

    /** Update one or more spending limits. Sends one PATCH per frequency on the backend. */
    updateCardLimits: async (cardId: string, limits: RainCardLimit[]): Promise<void> => {
        await rainRequest<{ ok: boolean }>({
            method: 'PATCH',
            path: `/rain/cards/${cardId}`,
            body: { limits },
        })
    },

    /**
     * Reveal the PIN for a card. Returns `null` when the card has no PIN set
     * yet (fresh cards are issued without a PIN — user has to set one).
     * Throws RainCardRateLimitError on 429.
     */
    getCardPin: async (cardId: string): Promise<string | null> => {
        const { pin } = await rainRequest<{ pin: string | null }>({
            method: 'GET',
            path: `/rain/cards/${cardId}/pin`,
            stepUp: true,
            rateLimitSensitive: true,
            noStore: true,
        })
        return pin
    },

    /** Set or change a card's PIN. */
    setCardPin: async (cardId: string, pin: string): Promise<void> => {
        await rainRequest<{ ok: boolean }>({
            method: 'PUT',
            path: `/rain/cards/${cardId}/pin`,
            stepUp: true,
            body: { pin },
            noStore: true,
        })
    },
}
