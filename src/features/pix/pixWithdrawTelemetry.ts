import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import type { ProviderCode } from '@/types/capabilities'

/**
 * Client stages of one Pix key withdrawal attempt (`pix_withdraw_stage`, TASK-25863): the Confirm
 * tap, the open's answer and, on a `deposit-with-id` withdrawal, the wallet's routing, the passkey
 * prompt, the returned signature and the mined send. The property names are `qr_payment_stage`'s
 * (qr-payment-telemetry.ts), so both funnels read the same way.
 *
 * - `elapsed_ms` is monotonic and runtime-local (performance.now, never Date).
 * - A stage that did not happen is not reported. Every attempt ends with one `attempt_finished`.
 * - A tap that signs a withdrawal an earlier tap opened is an attempt of its own, marked `continuation` on
 *   every stage: it opens nothing, so it reports no `lock_ready`.
 * - Every label is drawn from a closed set: no Pix key, name, tax id, amount, address or intent id.
 * - Nothing here can throw or block: capture failures are swallowed.
 */

export type PixWithdrawStage =
    | 'pay_clicked'
    | 'lock_ready'
    | 'strategy_ready'
    | 'signing_preparation_ready'
    | 'signature_ready'
    | 'request_sent'
    | 'attempt_finished'

/** `unknown`: the money's outcome could not be observed (the send may have gone out). */
export type PixWithdrawStageOutcome = 'success' | 'failed' | 'cancelled' | 'unknown'

export type PixWithdrawStageStrategy = 'smart-only' | 'mixed' | 'collateral-only'

export interface PixWithdrawStageDetail {
    outcome?: PixWithdrawStageOutcome
    strategy?: PixWithdrawStageStrategy
    /** `lock_ready` refusals only: the API's wire code. */
    failureCode?: string
    /** `pay_clicked` and `signing_preparation_ready`: an op prepared at the review, its commitment only, or nothing. */
    prepared?: 'op' | 'commitment' | 'none'
}

export interface PixWithdrawAttemptTelemetry {
    stage: (stage: PixWithdrawStage, detail?: PixWithdrawStageDetail) => void
}

export const PIX_WITHDRAW_STAGE_SCHEMA_VERSION = 1

function newAttemptId(): string {
    try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
    } catch {
        // an insecure context refuses WebCrypto: the layout below is enough to join the stages
    }
    // RFC 4122 v4 layout from Math.random
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })
}

function monotonicNow(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0
}

export function createPixWithdrawAttemptTelemetry(context: {
    provider?: ProviderCode
    continuation?: boolean
}): PixWithdrawAttemptTelemetry {
    const attemptId = newAttemptId()
    const startedAt = monotonicNow()
    let lastElapsed = 0
    let finished = false
    // known from `strategy_ready` on; every later stage carries it
    let strategy: PixWithdrawStageStrategy | undefined

    const stage: PixWithdrawAttemptTelemetry['stage'] = (name, detail) => {
        // one end per attempt, and nothing after it
        if (finished) return
        if (name === 'attempt_finished') finished = true
        try {
            const elapsed = Math.max(lastElapsed, Math.round(monotonicNow() - startedAt))
            lastElapsed = elapsed
            if (detail?.strategy) strategy = detail.strategy
            posthog.capture(ANALYTICS_EVENTS.PIX_WITHDRAW_STAGE, {
                schema_version: PIX_WITHDRAW_STAGE_SCHEMA_VERSION,
                client_payment_attempt_id: attemptId,
                source: 'client',
                stage: name,
                elapsed_ms: elapsed,
                ...(context.provider ? { provider: context.provider } : {}),
                ...(context.continuation ? { continuation: true } : {}),
                ...(strategy ? { strategy } : {}),
                ...(detail?.outcome ? { outcome: detail.outcome } : {}),
                ...(detail?.failureCode ? { failure_code: detail.failureCode } : {}),
                ...(detail?.prepared ? { prepared: detail.prepared } : {}),
            })
        } catch {
            // analytics must never delay or fail a withdrawal
        }
    }

    return { stage }
}
