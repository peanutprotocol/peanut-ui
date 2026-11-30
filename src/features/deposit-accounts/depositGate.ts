import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { gateSupportCase, getGateReasonCode, type GateState } from '@/utils/capability-gate'
import type { FeatureReport } from '@/types/capabilities'
import { DEPOSIT_RAILS } from './rails'
import type { DepositCorridor, UnavailableCause, ClaimableCorridor } from './types'

/**
 * What the corridor list does with the app's capability gate.
 *
 * Deposit accounts do not get their own idea of "is this user allowed yet".
 * `gateFor('deposit', { channel: 'bank', country })` already answers that for
 * every bank surface, and the answer carries the provider's own message and
 * the action that clears it.
 *
 * The gate kind decides what the banner offers, because the kinds are not
 * interchangeable: `pending` and `waiting-on-provider` have nothing for the
 * user to do, `accept-tos` needs a consent link, and a terminal rejection
 * needs support. Sending all of them to "Verify your identity" is how a
 * verified user ends up in a Sumsub run that cannot help them.
 */
type DepositGateAction =
    | 'verify'
    /** `verify` for an ID check left before the scan was sent: the button continues it (TASK-25514) */
    | 'resume-id'
    /** `verify` while the sent ID check is reviewed: nothing to press, the drawer says so */
    | 'id-in-review'
    | 'accept-tos'
    | 'provide-email'
    | 'support'
    /** the user holds as many accounts as we open by default — support opens another */
    | 'account-limit'
    /** the provider is reviewing this corridor; the screen waits and continues by itself */
    | 'pending-review'
    /** the provider's review of this corridor waits on the user; the hosted check clears it */
    | 'finish-review'
    /** the same block, where the app has no way to start the hosted check: a person does */
    | 'finish-review-support'
    /**
     * A verified user whose own review for this corridor waits on them
     * (backend `cause: 'review-action'`). The capability gate's action clears
     * it, but its words are the identity ones, which are false here.
     */
    | 'provider-review'
    /**
     * The rail is blocked by the residence rule, not by a review (capability
     * reason `residence_bank_restricted` or `uk_resident_blocked`, api#1738).
     * Support cannot lift it, so the drawer states it and closes.
     */
    | 'residence-restricted'
    /**
     * No residence is approved yet and Sumsub holds no address to approve one
     * from (backend `cause: 'address-required'`, TASK-24662): the address step
     * clears it. `address-retry` after Sumsub refused the last answer.
     */
    | 'provide-address'
    | 'address-retry'
    /** the address is with Sumsub (`address-in-review`); the drawer waits */
    | 'address-in-review'
    | 'none'

/** The reasons the BACKEND gives, beside the ones the capability gate gives. */
type DepositBlock = NonNullable<ClaimableCorridor['blockedBy']>

const DEPOSIT_BLOCKS: ReadonlySet<string> = new Set<DepositBlock>([
    'account-limit',
    'endorsement-pending',
    'endorsement-required',
])

/** Did the backend's terms produce this notice, rather than the capability gate? */
export function isDepositBlock(kind: GateState['kind'] | DepositBlock): kind is DepositBlock {
    return DEPOSIT_BLOCKS.has(kind)
}

/**
 * Gate kinds where verification is a step THIS user can actually take.
 *
 * `needs-identity` is the obvious one and used to be the only one the rows
 * asked about. It is not the answer a real unverified user gets: their rails
 * come back `requires-info` with a `sumsub:identity` action on them, and the
 * resolver answers `fixable-rejection` — a concrete action, with the
 * provider's own sentence attached. The rows read neither, so four corridors
 * said "Not set up" on a disabled row while the screen behind them was ready
 * to say "Verify your identity first" and open the flow that clears it.
 *
 * `needs-enrollment` is deliberately absent. There the user IS verified and
 * simply has no rail for this corridor, so sending them to verification again
 * cannot open it — that row is correctly closed. `blocked-rejection` is absent
 * for the opposite reason: it is terminal, and only a person can lift it.
 */
const OFFERS_VERIFICATION: ReadonlySet<GateState['kind']> = new Set<GateState['kind']>([
    'needs-identity',
    'fixable-rejection',
    'restart-identity',
])

/** Does this gate name a verification step the user can take right now? */
export function offersVerification(gate: GateState | undefined): boolean {
    return !!gate && OFFERS_VERIFICATION.has(gate.kind)
}

/**
 * Gate kinds where the user has no usable identity: the only ones a row may
 * say "Verify" for. `fixable-rejection` is a verified user with one more
 * thing the provider asked for, so its row names the ask, not the identity.
 */
const NEEDS_IDENTITY: ReadonlySet<GateState['kind']> = new Set<GateState['kind']>([
    'needs-identity',
    'restart-identity',
])

export function needsIdentity(gate: GateState | undefined): boolean {
    return !!gate && NEEDS_IDENTITY.has(gate.kind)
}

/**
 * Gate kinds that only say "this user holds no working rail here yet".
 *
 * Two corridors are offered before the user has a rail: the tap asks the
 * provider for a review, and the rail arrives when the review passes. For those
 * the capability gate can never be `ready` first, so it must not answer first.
 * A verified user read `needs-enrollment` there and was sent to identity
 * verification, which cannot grant a provider review. Once the tap recorded the
 * request the gate read `pending`, and the screen said "nothing for you to do"
 * while the backend reported a review waiting on the user.
 *
 * `needs-identity` is deliberately absent: a user who has not verified is told
 * that first.
 */
const NO_RAIL_YET: ReadonlySet<GateState['kind']> = new Set(['needs-enrollment', 'pending', 'waiting-on-provider'])

export interface DepositGateView {
    /** rows are tappable */
    claimable: boolean
    /** the banner above the list, when there is something to say */
    notice?: {
        kind: GateState['kind'] | DepositBlock
        /** the provider's own words, when it gave any */
        message: string | null
        reasonCode?: string
        /** what the button does, or `none` when the user can only wait */
        action: DepositGateAction
        /** the terms link, on the one kind that has one */
        tosUrl?: string
        /** `residence-restricted` for a UK residence: the UK rule has its own words */
        ukResidence?: true
    }
}

/**
 * A provider or our own setup acts next and the user only waits (`pending`,
 * `waiting-on-provider`). Its row reads "Under review" and its tap opens the
 * wait drawer, never "we cannot open" (TASK-24909).
 */
export function isWaitView(view: DepositGateView): boolean {
    return view.notice?.action === 'none'
}

const ACTION_BY_BLOCK: Record<DepositBlock, DepositGateAction> = {
    'account-limit': 'account-limit',
    'endorsement-pending': 'pending-review',
    'endorsement-required': 'finish-review',
}

const ACTION_BY_KIND: Record<GateState['kind'], DepositGateAction> = {
    loading: 'none',
    ready: 'none',
    // nothing for the user to do — ours in flight, or the provider reviewing
    pending: 'none',
    'waiting-on-provider': 'none',
    'accept-tos': 'accept-tos',
    'needs-identity': 'verify',
    'needs-enrollment': 'verify',
    'fixable-rejection': 'verify',
    'restart-identity': 'verify',
    // an already-verified user whose email never reached the provider. Sumsub
    // cannot clear it; the email sheet can, and sending them to Sumsub instead
    // burns an attempt and leaves the rail exactly as blocked as it was.
    'provide-email': 'provide-email',
    // terminal: re-verifying cannot clear it, so do not offer to
    'blocked-rejection': 'support',
}

/**
 * The block the backend put on this corridor, as the same notice shape.
 *
 * The capability gate cannot know about any of them: the account cap is a
 * billing decision, and a provider review is a queue at the provider. A review
 * that waits on the USER is its own kind. The user is already verified, and
 * identity verification cannot grant the review, so it never reuses that flow.
 */
function blockNotice(blockedBy: DepositBlock): DepositGateView {
    return { claimable: false, notice: { kind: blockedBy, message: null, action: ACTION_BY_BLOCK[blockedBy] } }
}

/**
 * `loading` blocks without shouting: a banner on first paint is noise, and the
 * rows come alive on their own a moment later.
 *
 * The capability gate is asked first. A user who has not verified is not told
 * about an account cap they are nowhere near, and a corridor is never blocked
 * for two reasons at once. The one exception is a corridor the backend offers
 * while the gate only says "no rail yet" — see `NO_RAIL_YET`.
 */
export function depositGateView(gate: GateState, claimable?: ClaimableCorridor): DepositGateView {
    if (gate.kind === 'loading') return { claimable: false }
    const supplementInReview = gate.kind === 'pending' && gate.reason?.code === 'requirements_in_review'
    if (gate.kind === 'ready' || (claimable && NO_RAIL_YET.has(gate.kind) && !supplementInReview)) {
        return claimable?.blockedBy ? blockNotice(claimable.blockedBy) : { claimable: true }
    }

    const residenceCode = gate.kind === 'blocked-rejection' ? gate.reason?.code : undefined
    if (residenceCode === 'uk_resident_blocked' || residenceCode === 'residence_bank_restricted') {
        return {
            claimable: false,
            notice: {
                kind: gate.kind,
                // the app's own localized words; the backend sentence is English
                message: null,
                action: 'residence-restricted',
                ...(residenceCode === 'uk_resident_blocked' ? { ukResidence: true as const } : {}),
            },
        }
    }

    return {
        claimable: false,
        notice: {
            kind: gate.kind,
            message: 'userMessage' in gate ? (gate.userMessage ?? null) : null,
            // a code with app copy is worded by the drawer: the backend sentence is English (TASK-24969)
            ...(supplementInReview || gateSupportCase(gate) || reasonCodeKey(getGateReasonCode(gate))
                ? { reasonCode: getGateReasonCode(gate) }
                : {}),
            action: ACTION_BY_KIND[gate.kind],
            tosUrl: gate.kind === 'accept-tos' ? gate.tosUrl : undefined,
        },
    }
}

/** The provider preview can see setup or review before the rail report catches up. */
export function applyDepositPreviewGate(gate: GateState, cause: UnavailableCause | undefined): GateState {
    if (gate.kind !== 'ready' && gate.kind !== 'needs-enrollment') return gate
    if (cause === 'setup-pending' || cause === 'review-pending' || cause === 'review-action') return { kind: 'pending' }
    if (cause === 'review-closed') return { kind: 'blocked-rejection', userMessage: null }
    return gate
}

/**
 * Narrow a `ready` corridor gate using the API's feature report for that
 * corridor's currency. Keeps `PIX_BR` route gating separate so callers that
 * intentionally read raw `capabilities.features` (e.g. add-money readiness)
 * never inherit `withPixRoute` overrides.
 */
export function narrowDepositGateByFeatureReport(
    gate: GateState,
    corridor: DepositCorridor,
    features: FeatureReport | undefined
): GateState {
    if (gate.kind !== 'ready') return gate
    const rail = DEPOSIT_RAILS[corridor]
    const report = features?.[rail.provider === 'manteca' ? 'local' : 'bank']?.accounts[rail.currency]
    if (!report || report.state === 'on') return gate
    if (report.state === 'pending' || report.state === 'setting_up') return { kind: 'pending' }
    if (report.state === 'refused') return { kind: 'blocked-rejection', userMessage: null }
    return { kind: 'needs-enrollment' }
}
