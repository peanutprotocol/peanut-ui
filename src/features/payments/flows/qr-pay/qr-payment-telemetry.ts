import posthog from 'posthog-js'
import { boundedPixQrHost, type PixQrHost } from '@/utils/pix-qr-host'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { emitStuckSignal } from '@/features/stuck-detector/signalTap'
import { API_ERROR_CODES } from '@/services/api-error'
import type { ProviderCode } from '@/types/capabilities'

/**
 * Client half of the `qr_payment_stage` contract (TASK-22692). One attempt =
 * one signed payment; the id is minted at Pay, before any open-amount init,
 * and rides on the completion request so the server's stages join to ours.
 *
 * Rules the contract sets and this module enforces:
 * - `elapsed_ms` is monotonic and runtime-local (performance.now, never Date),
 *   so nobody subtracts it from a server clock.
 * - A stage that did not happen is not reported; there is no zero-duration
 *   success. Failures, pending and unknown outcomes ARE reported, with `outcome`.
 * - Every label is drawn from a closed set: no free-form strings reach analytics.
 * - Nothing here can throw or block: capture failures are swallowed.
 * - No QR payload, signature, callData, address, name or provider payload.
 */

export type QrPaymentClientStage =
    | 'pay_clicked'
    | 'lock_ready'
    | 'strategy_ready'
    | 'preflight_ready'
    | 'signing_preparation_ready'
    | 'signature_ready'
    | 'request_sent'
    | 'response_received'
    | 'success_committed'
    | 'attempt_finished'

/**
 * Shared client/server vocabulary. `unknown` is for an attempt whose money
 * outcome the client could not observe (transport failure after the request
 * left, an unclassified submit error) — the screen says "status unknown" and
 * so must the telemetry; only a deterministic rejection is `failed`.
 */
export type QrPaymentStageOutcome = 'success' | 'failed' | 'pending' | 'cancelled' | 'unknown'

export type QrPaymentStageStrategy = 'smart-only' | 'mixed' | 'collateral-only'

/** Same closed rail set as the API's `boundedQrType`. */
export type QrPaymentStageQrType = 'PIX' | 'QR3' | 'CODI' | 'OTHER'

export interface QrPaymentStageDetail {
    outcome?: QrPaymentStageOutcome
    strategy?: QrPaymentStageStrategy
    /** `signing_preparation_ready` only: whether the pre-Pay candidate was signed. */
    preparation?: 'reused' | 'fresh'
    /**
     * `pay_clicked` and `signing_preparation_ready` on a Pix pay route (TASK-25863): the tap signed an op
     * prepared at the review, opened the review's prepared commitment, or prepared nothing.
     */
    prepared?: 'op' | 'commitment' | 'none'
    /**
     * `lock_ready` failures only: the deterministic refusal code, so a refused
     * sender id (a support case) is distinguishable from a cap hit.
     */
    failureCode?: string
}

export interface QrPaymentAttemptTelemetry {
    readonly attemptId: string
    stage: (stage: QrPaymentClientStage, detail?: QrPaymentStageDetail) => void
}

export const QR_PAYMENT_STAGE_SCHEMA_VERSION = 1

/** The `lastErrorCode` a failed QR attempt leaves in the helper's bug report. */
export const QR_PAYMENT_FAILED_SIGNAL = 'qr_payment_failed'

/**
 * Who serves the payment, as the API names it (Manteca's QR routes, or the provider the pay route
 * names): the events are the same for every provider, and this property tells them apart.
 */
export type QrPaymentStageProvider = ProviderCode

/**
 * Bound a rail label to the API's vocabulary. Accepts either the lock's
 * provider type (`QR3_PAYMENT`, `PIX`) or the scanner's `EQrType` name
 * (`MERCADO_PAGO`, `ARGENTINA_QR3`, `PIX_KEY`); anything else is `OTHER`.
 */
export function boundedQrType(value: string | null | undefined): QrPaymentStageQrType | undefined {
    if (!value) return undefined
    const upper = value.toUpperCase()
    if (upper.startsWith('PIX')) return 'PIX'
    if (upper.includes('QR3') || upper === 'MERCADO_PAGO') return 'QR3'
    if (upper.startsWith('CODI')) return 'CODI'
    return 'OTHER'
}

function newAttemptId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
    // RFC 4122 v4 layout from Math.random — only for runtimes without WebCrypto.
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })
}

function monotonicNow(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0
}

export function createQrPaymentAttemptTelemetry(context: {
    qrType: QrPaymentStageQrType | undefined
    pixQrHost?: PixQrHost
    provider?: QrPaymentStageProvider
    /** A tap that signs a payment an earlier tap opened: every stage says so, and it reports no `lock_ready`. */
    continuation?: boolean
}): QrPaymentAttemptTelemetry {
    const attemptId = newAttemptId()
    const startedAt = monotonicNow()
    let lastElapsed = 0
    let finished = false
    // Known from `strategy_ready` on; every later stage carries it.
    let strategy: QrPaymentStageStrategy | undefined
    // A refused open whose payment already exists is read next, not failed: its outcome is still unknown.
    let paymentAlreadyOpen = false

    const stage: QrPaymentAttemptTelemetry['stage'] = (name, detail) => {
        // One terminal event per attempt, whichever path reaches it first.
        if (finished) return
        if (name === 'attempt_finished') finished = true
        if (name === 'lock_ready' && detail?.failureCode === API_ERROR_CODES.PIX_PAYMENT_EXISTS)
            paymentAlreadyOpen = true
        try {
            const elapsed = Math.max(lastElapsed, Math.round(monotonicNow() - startedAt))
            lastElapsed = elapsed
            if (detail?.strategy) strategy = detail.strategy
            posthog.capture(ANALYTICS_EVENTS.QR_PAYMENT_STAGE, {
                schema_version: QR_PAYMENT_STAGE_SCHEMA_VERSION,
                client_payment_attempt_id: attemptId,
                source: 'client',
                stage: name,
                elapsed_ms: elapsed,
                ...(context.qrType ? { qr_type: context.qrType } : {}),
                ...(context.provider ? { provider: context.provider } : {}),
                ...(context.continuation ? { continuation: true } : {}),
                ...(context.qrType === 'PIX' ? { pix_qr_host: boundedPixQrHost(context.pixQrHost) } : {}),
                ...(strategy ? { strategy } : {}),
                ...(detail?.outcome ? { outcome: detail.outcome } : {}),
                ...(detail?.preparation ? { preparation: detail.preparation } : {}),
                ...(detail?.prepared ? { prepared: detail.prepared } : {}),
                ...(detail?.failureCode ? { failure_code: detail.failureCode } : {}),
            })
        } catch {
            // Analytics must never delay or fail a payment.
        }
        // QR failures are a stage outcome, not a `*_failed` event, so the Peanut helper hears them here.
        // Direct, not through PostHog's before_send, so it also works with capture off.
        if (name === 'attempt_finished' && detail?.outcome === 'failed' && !paymentAlreadyOpen) {
            emitStuckSignal('moneyFailed', QR_PAYMENT_FAILED_SIGNAL)
        }
    }

    return { attemptId, stage }
}

export function trackPixQrInitResult(
    host: PixQrHost,
    outcome: 'ready' | 'refused' | 'unavailable',
    provider?: QrPaymentStageProvider
): void {
    try {
        posthog.capture(ANALYTICS_EVENTS.PIX_QR_INIT_RESULT, {
            pix_qr_host: boundedPixQrHost(host),
            outcome,
            ...(provider ? { provider } : {}),
        })
    } catch {
        // Telemetry must not change the init result.
    }
}
