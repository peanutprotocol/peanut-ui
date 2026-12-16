/**
 * Capability contract — the single shape the frontend consumes to answer
 * "what can this user do, and what's needed to unlock more?". Computed
 * backend-side by the resolver and embedded in /get-user (at the TOP LEVEL of
 * the response, sibling of `user`) and served standalone by GET /users/capabilities.
 * The FE reads this and nothing else; no provider-state interpretation lives on
 * the client.
 *
 * INTERIM: these interfaces are hand-mirrored from the peanut-api-ts contract
 * (`src/kyc/capabilities/types.ts`). They will be REPLACED by the generated
 * OpenAPI type (`pnpm gen:api` → `src/types/api.generated.ts`) once the API PR's
 * OpenAPI snapshot lands. Until then, this file is the source of truth FE-side.
 * Keep it byte-for-byte aligned with the backend contract.
 *
 * See engineering/projects/kyc-2.0/capabilities-rehaul-plan.md.
 */

import type { paths } from '@/types/api.generated'
import type { InformationRequestSummary } from '@/services/information-requests.types'

/** A rail's provider code, as the capabilities schema enumerates it: a new provider arrives with the API's types. */
export type ProviderCode =
    paths['/users/capabilities']['get']['responses'][200]['content']['application/json']['capabilities']['rails'][number]['provider']

/** Capability status of a single rail, provider-neutral. */
export type RailCapabilityStatus =
    | 'enabled' // user can use this rail now
    | 'pending' // provisioning/submitted, no user action needed — poll
    | 'requires-info' // user must complete a nextAction to unlock
    | 'blocked' // cannot be unlocked (restriction / final rejection)

/**
 * What a user can DO on a rail. A single rail can support a payment to a
 * merchant (`pay`, e.g. a QR code) distinctly from first-party bank movements
 * (`deposit` / `withdraw`) — and these can have different statuses on the SAME
 * rail. Manteca splits pool QR pay from first-party deposit/withdraw. Rain uses
 * `pay` to distinguish an enabled application rail from a currently issued,
 * non-canceled card.
 */
export type RailOperation = 'pay' | 'deposit' | 'withdraw'

/** Stable rail identifier: `${provider}.${methodCode-lowercased}` e.g. 'bridge.ach_us'. */
export type RailId = `${ProviderCode}.${string}`

export interface CapabilityReason {
    code: string // normalized: 'proof_of_address' | 'manteca_us_nationality' | 'document_rejected' | …
    userMessage: string // friendly, display-ready
    /**
     * Optional technical detail captured from a provider response or a
     * pipeline-side failure (REQUIRES_SUPPORT). Not user-facing copy — the FE
     * forwards it to the Crisp pre-fill so the support agent sees what broke.
     */
    details?: string
}

/**
 * User-facing categorization of how a rail moves money — what the customer
 * SEES, not which provider serves it.
 *   - `bank`     bank account on either end (ACH, SEPA, SPEI, PIX, AR bank-transfer, faster-payments)
 *   - `card`     spending via a Peanut card (Rain's product)
 *   - `qr-only`  QR scan with no first-party bank account involvement (MercadoPago wallet)
 *
 * Computed BE-side from `method` — the FE never has to enumerate which
 * methods are bank/card/qr.
 */
export type RailChannel = 'bank' | 'card' | 'qr-only'

export interface RailCapability {
    id: RailId
    provider: ProviderCode
    method: string // 'ACH_US'
    /** User-facing channel: bank / card / qr-only. Derived BE-side from `method`. */
    channel: RailChannel
    country: string // jurisdiction, not strict ISO-2: 'US' | 'EU' | 'GLOBAL' | …
    currency: string
    status: RailCapabilityStatus
    /**
     * Per-operation refinement of `status`. ABSENT → `status` applies to every
     * operation (Bridge). PRESENT → read the
     * specific op, falling back to `status`: `operations?.[op] ?? status`.
     * Only operations the method actually supports are listed.
     */
    operations?: Partial<Record<RailOperation, RailCapabilityStatus>>
    /** keys into NextAction.key — actions that unlock currently-unavailable operations on this rail. */
    blockingActions?: string[]
    /**
     * Non-blocking hints — actions the user CAN take on a rail that's otherwise
     * working (the rail stays usable): the Bridge advisory pre-empt (a future-dated
     * requirement whose NextAction carries `effectiveDate`) and the Manteca
     * cap-nudge. Distinct from `blockingActions` so the FE never gates on them.
     */
    hintActions?: string[]
    /** present for requires-info / blocked — normalized reason for uniform FE rendering. */
    reason?: CapabilityReason
    /**
     * THE verdict (BE refactor step 3). Derived server-side from the same
     * emission as the legacy status/reason/actions triple, so the two shapes
     * can never disagree. The gate renders this instead of re-deriving
     * fixable/terminal from status + reason codes + action kinds; the legacy
     * fields remain until the BE's step-5 cleanup.
     */
    resolved?: ResolvedRail
    /**
     * ISO timestamp of the last change to a pending or Bridge-review rail;
     * absent on an API deployed before the field. A pending rail
     * untouched for a day is stuck, not provisioning — the processing drawer
     * stops promising a quick setup past that.
     */
    pendingSince?: string
}

/**
 * The one verdict per rail. `status` collapses the legacy triple:
 *   - `fixable` — the user can self-serve (document resubmit / accept-tos /
 *     provide-email); `blocking.selfHealKind` names the flow
 *   - `blocked` — no self-serve path (contact support / restriction / terminal)
 *   - `pending` — nothing to do but wait; `nextAction.kind === 'wait'` marks a
 *     provider-review wait (FE renders waiting-on-provider) vs provisioning
 */
export interface ResolvedRail {
    status: 'enabled' | 'pending' | 'fixable' | 'blocked'
    /** present when status is fixable/blocked */
    blocking?: {
        code: string
        userMessage: string
        selfHealable: boolean
        selfHealKind?: 'document-resubmit' | 'restart-identity' | 'provide-email' | 'contact-support'
        /** support pre-fill only, never user-facing copy */
        details?: string
    }
    /**
     * The full action object (not just a key): the first blocking action, or —
     * on an enabled rail — the advisory hint (its `effectiveDate` rides on the
     * action itself).
     */
    nextAction?: NextAction
}

/**
 * Action kinds the FE dispatches on:
 *   - `sumsub`            — mint a token for an RFI applicant action
 *   - `accept-tos`        — open Bridge's hosted ToS link
 *   - `wait`              — backend is processing; no user action needed
 *   - `contact-support`   — terminal blocker; open the support drawer
 *   - `restart-identity`  — reset the Sumsub IDENTITY step and re-open the
 *                           WebSDK so the user can verify with a different
 *                           document (used for the country-not-supported CTA
 *                           on Manteca-only rails; user has a self-fix path).
 *   - `bridge-hosted`     — open Bridge's hosted verification flow (the
 *                           catch-all for requirements with no native Sumsub
 *                           mapping); exchange the key for a URL via
 *                           startHostedVerification().
 *   - `rain-hosted`       — open Rain's card-member portal to complete a card
 *                           remediation (proof of address, identity re-upload,
 *                           additional information, or card terms); exchange
 *                           the key for a URL via startHostedVerification(),
 *                           same handoff and settle window as bridge-hosted.
 *   - `questions`         — a provider waits on an answer the app asks: open
 *                           the add-later questions of `feature`.
 */
export type NextActionKind =
    | 'sumsub'
    | 'accept-tos'
    | 'wait'
    | 'contact-support'
    | 'restart-identity'
    | 'provide-email'
    | 'bridge-hosted'
    | 'rain-hosted'
    | 'questions'

export interface NextAction {
    key: string // stable id, referenced by RailCapability.blockingActions
    kind: NextActionKind
    purpose: string // 'unlock-bridge-sepa' | 'rain-card' | 'raise-manteca-limit' | …
    /** for kind:'sumsub' — registry key, NOT a literal level name. FE passes it back to start-action. */
    levelKey?: string
    /** for kind:'accept-tos' */
    tosUrl?: string
    /**
     * Advisory (non-blocking) actions only — surfaced via RailCapability.hintActions.
     * ISO date the requirement becomes blocking (Bridge future_requirements[].effective_date);
     * absent on current/blocking actions. The FE renders a skippable "complete before {date}" pre-empt.
     */
    effectiveDate?: string
    /** The provider requirement key, for telemetry / FE branching. */
    requirementKey?: string
    requirementKeys?: string[]
    /**
     * The rail currency this action unlocks (e.g. 'USD' | 'EUR' | 'GBP' | 'MXN'),
     * set on the `bridge-hosted` catch-all so the task copy can NAME the corridor
     * ("Finish verifying to unlock euro bank transfers") instead of the generic
     * "bank transfers". Absent when no single rail scopes the action.
     */
    currency?: string
    /**
     * `restart-identity` after a plan refusal only: the providers the plan
     * closed, each with its reason code. A refused provider was never
     * enrolled, so no rail names it.
     */
    refused?: { provider: ProviderCode; reason: string }[]
    /** for kind:'questions' — the feature whose open questions the app shows. */
    feature?: 'bank' | 'card' | 'local'
}

export interface CapabilityRestriction {
    code: string // 'manteca_us_nationality' | …
    affectedRailIds: RailId[]
    userMessage: string
}

/**
 * Which provider serves an operation on a method for this user, and what the
 * user's step is there (api `routing/route-for.ts`). The backend picks the
 * provider; the app mounts that provider's screens and decides nothing.
 * Typed from the generated contract.
 */
export type CapabilityRoute =
    paths['/users/capabilities']['get']['responses'][200]['content']['application/json']['capabilities']['routes'][number]

/** The block embedded in /get-user (top-level) and returned by GET /users/capabilities. */
export interface UserCapabilities {
    rails: RailCapability[]
    nextActions: NextAction[]
    restrictions: CapabilityRestriction[]
    /** One route per operation and method a provider serves (today PIX_BR deposit and withdraw). Absent on an older API. */
    routes?: CapabilityRoute[]
    /** The one answer to "what can this user do", per feature. The app renders it and decides nothing. */
    features?: FeatureReport
    /**
     * A provider's requests for more information about the user's account (mono projects/bridge-rfis.md
     * 3.4). Absent on an older API. Read it through `readInformationRequests` (`services/information-requests.ts`).
     */
    informationRequests?: unknown
}

/**
 * The state of one feature, or of one bank account by currency (api
 * `kyc/feature-report.ts`):
 *   - on              — it moves money now
 *   - setting_up      — the provider is opening it; `action` is the wait marker while it reviews
 *   - action_required — the user has a step: `action` is a `nextActions` key, or `verify` (identity first)
 *   - refused         — closed; `action` names the only way out (support, a new identity check), if any
 *   - ready           — allowed and not opened yet; `activate` when its first use opens it
 *   - pending         — the API could not tell yet
 */
export type FeatureReportState = 'on' | 'setting_up' | 'action_required' | 'refused' | 'ready' | 'pending'

export interface FeatureReportEntry {
    state: FeatureReportState
    reason?: string
    message?: string
    action?: string
    since?: string
    /**
     * False when where the user lives closes it: the screens do not show it. Absent on an API before
     * api#2301; read it through `isOffered` (`features/kyc-features/reportFields.ts`).
     */
    offered?: boolean
    /** The provider that decides it. Absent on an API before api#2301: the app's own registry names one. */
    provider?: ProviderCode
    /**
     * On a `setting_up` entry: true while a provider, or the address review, reviews it ("Under review").
     * Absent before the API sends it: every `setting_up` reads "Getting ready".
     */
    inReview?: boolean
    /**
     * Set by the app, never sent on the entry: the provider's request for more information that holds this
     * account (`withInformationRequests`, from `capabilities.informationRequests`). `statusWord` reads it.
     */
    informationRequest?: InformationRequestSummary
}

export interface FeatureAccountsEntry extends FeatureReportEntry {
    /** By currency: USD EUR GBP MXN for bank, BRL ARS for local. */
    accounts: Record<string, FeatureReportEntry>
}

export interface FeatureReport {
    qr: FeatureReportEntry
    local: FeatureAccountsEntry
    bank: FeatureAccountsEntry
    card: FeatureReportEntry
}

/**
 * Provider-agnostic identity-verification status — the second FE-facing
 * read-model (sibling to {@link UserCapabilities}), embedded top-level in
 * /get-user. The user does ONE identity check (documents); this is its status.
 * The FE NEVER learns a provider name — Bridge/Manteca approval lives in the
 * rail capability statuses, not here.
 */
export type IdentityVerificationStatus = 'not_started' | 'processing' | 'verified' | 'action_required' | 'failed'

export interface IdentityVerification {
    oneShot?: boolean
    status: IdentityVerificationStatus
    /** present for action_required / failed — friendly, display-ready, provider-neutral. */
    actionMessage?: string
    /**
     * Stable machine code + copy for WHY a `failed` identity failed, when the BE
     * can tell. Mirrors `reason` on the rail side: branch on `code` to pick a
     * screen, render localized copy from the catalog, fall back to `userMessage`
     * for codes this build doesn't know. Absent ⇒ terminal, cause unknown ⇒
     * today's generic contact-support ending.
     */
    reason?: CapabilityReason
    /**
     * For `failed` only: whether a fresh attempt could plausibly succeed.
     *
     * false ⇒ a decision was made (fraud, sanctions, age, jurisdiction); do NOT
     * offer a retry. true ⇒ the check itself errored, so retrying is meaningful.
     * Absent ⇒ an older backend that can't tell; treat as terminal, since
     * offering a retry that cannot pass is the worse of the two mistakes.
     */
    canRetry?: boolean
    /** normalized rejection labels for specific guidance (action_required / failed). */
    rejectLabels?: string[]
    /**
     * The provider's rejection tier, when the API sends it. `FINAL` is a
     * decision even while `status` is action_required (a completed follow-up
     * level can be stored that way); `RETRY` means a resubmit can pass.
     * Absent on an older API: the labels decide (isTerminalRejection).
     */
    rejectType?: 'RETRY' | 'FINAL'
    /** ISO timestamp the user submitted their verification. */
    submittedAt?: string
    /** Set by the API only for an uploaded identity check awaiting a decision. */
    reviewPending?: boolean
    /**
     * Set by the API only on `verified` when an identity restart was opened (`REVERIFYING`
     * with nothing submitted yet). Keeps `status: 'verified'` so already-working rails keep
     * working while `/verify`, Settings, and bank setup surface the unfinished ID check.
     */
    restartPending?: boolean
    /**
     * True only on `action_required` when nothing is submitted for the current attempt: the user
     * continues the check. Absent on an API before api#2301, which shows no "Continue" line.
     */
    notSubmitted?: boolean
    /** ISO timestamp the decision landed. */
    reviewedAt?: string
}

/**
 * What the user declared at signup, as features (`signupIntents` on `/users/me`, api#2301). The API
 * computes it from `signupPreferences`; read it through `signupIntentsOf`, which falls back for an
 * older API.
 */
export interface SignupIntents {
    bank: boolean
    card: boolean
    local: boolean
    qr: boolean
}
