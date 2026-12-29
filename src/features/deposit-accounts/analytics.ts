import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import posthog from 'posthog-js'
import type { DepositCorridor } from './types'
import type { GateState } from '@/utils/capability-gate'
import type { AddressStepState } from './addressStep'

/**
 * What the get-paid flow reports, and what it deliberately does not.
 *
 * Every event carries the corridor and nothing else about the account. The
 * bank details are the product: an IBAN or a CLABE in the analytics stream is
 * a bank coordinate sitting in a system built for aggregate questions, so the
 * events answer "how many people got as far as sharing EUR details" and can
 * never answer "which details".
 *
 * `snake_case` property names and one verb per event, to match
 * `deposit_method_selected` and the rest of the deposit funnel.
 */
export function trackClaimStarted(corridor: DepositCorridor): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_CLAIM_STARTED, { corridor })
}

export function trackClaimFailed(corridor: DepositCorridor, reason: string): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_CLAIM_FAILED, { corridor, reason })
}

/**
 * A tap that became an account. The pair with `claim_started` is the one
 * number the funnel was missing: a start with no success and no failure is a
 * user who left, and nothing said how many of those there were.
 */
export function trackClaimed(corridor: DepositCorridor, currency: string): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_CLAIMED, { corridor, currency })
}

/** An account that costs money: its price was shown, the pay button tapped, the money sent, and how it ended. */
export type AccountPaymentKind = 'open' | 'switch_on' | 'renew'
export function trackAccountPaymentViewed(corridor: DepositCorridor, kind: AccountPaymentKind): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_PAYMENT_VIEWED, { corridor, kind })
}

export function trackAccountPaymentTapped(corridor: DepositCorridor, kind: AccountPaymentKind): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_PAYMENT_TAPPED, { corridor, kind })
}

export function trackAccountPaymentSubmitted(corridor: DepositCorridor): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_PAYMENT_SUBMITTED, { corridor })
}

export function trackAccountPaymentEnded(
    corridor: DepositCorridor,
    result: 'done' | 'refund_owed' | 'refunded' | 'review'
): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_PAYMENT_ENDED, { corridor, result })
}

/** The provider was asked to review this corridor, and later granted it. */
export function trackEndorsementRequested(corridor: DepositCorridor): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_ENDORSEMENT_REQUESTED, { corridor })
}

export function trackEndorsementApproved(corridor: DepositCorridor): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_ENDORSEMENT_APPROVED, { corridor })
}

export function trackDetailsViewed(corridor: DepositCorridor, status: string): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_DETAILS_VIEWED, { corridor, status })
}

// A first transfer starts in the holder's own bank. Keep this copy separate
// from details shared with a payer and from completed deposits.
export function trackIbanCopied(corridor: DepositCorridor): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_IBAN_COPIED, { corridor })
}

/** `method` is how it left the app — the share sheet or the clipboard. */
export function trackShared(corridor: DepositCorridor, method: 'share-sheet' | 'copy'): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_SHARED, { corridor, method })
}

/**
 * A corridor the user could not act on, and which gate kind stopped them. The
 * kind is the whole point: "blocked" as one number cannot tell a queue of
 * users waiting on a provider apart from users who need to press something.
 * The API's reason code and the hours waited name the provider answer that
 * holds them, without a DB read (TASK-25448). A code only, never the message.
 */
export function trackGateBlocked(
    corridor: DepositCorridor,
    kind: GateState['kind'],
    reasonCode?: string,
    pendingSince?: string,
    now: number = Date.now()
): void {
    const since = Date.parse(pendingSince ?? '')
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_GATE_BLOCKED, {
        corridor,
        gate_kind: kind,
        ...(reasonCode ? { reason_code: reasonCode } : {}),
        ...(Number.isFinite(since) ? { pending_hours: Math.max(0, Math.round((now - since) / 3_600_000)) } : {}),
    })
}

/**
 * The address step on a corridor (TASK-24662). A view is sent once per corridor
 * and state while the list is on screen; a refused answer the user sees also
 * sends `rejected`. Corridor and state only: never the address or the country.
 */
export function trackAddressStepViewed(corridor: DepositCorridor, state: AddressStepState): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_ADDRESS_STEP_VIEWED, { corridor, state })
    if (state === 'rejected') posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_ADDRESS_STEP_REJECTED, { corridor })
}

export function trackAddressStepStarted(corridor: DepositCorridor, retry: boolean): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_ADDRESS_STEP_STARTED, { corridor, retry })
}

export function trackAddressStepSubmitted(corridor: DepositCorridor): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_ADDRESS_STEP_SUBMITTED, { corridor })
}

/** The answer was approved and the user is back on the corridor they chose. */
export function trackAddressStepApproved(corridor: DepositCorridor): void {
    posthog.capture(ANALYTICS_EVENTS.DEPOSIT_ACCOUNT_ADDRESS_STEP_APPROVED, { corridor })
}
