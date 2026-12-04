import * as Sentry from '@/utils/sentry-lazy'

/**
 * The API refused a step it had itself offered: the app and the API disagree about what the user
 * can do next. From 8 Nov to 3 Dec 2026 Home sent the Manteca bank step to Bridge's resubmit
 * route; the API answered 404 to every tap and nothing reported it, because 4xx on /users routes
 * are expected noise elsewhere (TASK-25675). Each refusal sends one Sentry warning, grouped by
 * route, status and error code. mono prod-watch's `offered-step` check reads the `offered_step`
 * tag and files one Issue Inbox task per group.
 *
 * Not reported: 401 (the session expired, handled by auth), 429 (a cooldown the app shows),
 * 5xx (each caller already reports those), and an answer that names the step to take instead,
 * because the app follows it and the user is not stuck.
 */

/** The offered step the app started. Sentry tag `offered_step`. */
export type OfferedStep =
    | 'start_action'
    | 'hosted_verification'
    | 'resubmit'
    | 'identity_start'
    | 'identity_correction'
    | 'identity_restart'
    | 'qr_unlock'
    | 'residence_change'
    | 'feature_activation'
    | 'feature_reverification'
    | 'feature_intent'
    | 'document_attempt'
    | 'poa_skip'
    | 'bridge_tos'
    | 'deposit_account'
    | 'card_verification'
    | 'card_apply'
    | 'card_funding'
    | 'reconsent'

/** What a call site declares on its fetch (`offeredStep`); the fetch wrapper adds route, status and body. */
export interface OfferedStepContext {
    step: OfferedStep
    /** The action key family or provider, such as `sumsub`, `bridge-hosted` or `BRIDGE`. Tag `offered_step_family`. */
    family: string
}

/** Fields with which the API names the step to take instead (start-action, resubmit, restart, deposit accounts). */
const NEXT_STEP_FIELDS = ['fallback', 'requiredAction', 'nextAction', 'entry'] as const

/** Codes with which the API sends the app to another step, or tells it to wait. */
const NEXT_STEP_CODES = new Set([
    'RESTART_IDENTITY',
    'feature_reverification_required',
    'feature_selection_required',
    'paperwork_verification_required',
    'questions_missing',
    'identity_not_approved',
    'existing_verification',
    'PIX_PROVIDER_MOVED',
    'supplement_not_required',
    'supplement_changed',
    'nothing_owed',
    'RESIDENCE_ACTION_REVIEW_PENDING',
    'replacement_choice_frozen',
    'replacement_reset_required',
    'pending-residence-blocked',
    'collateral_not_deployed',
])

const asRecord = (body: unknown): Record<string, unknown> =>
    body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {}

const textFields = (body: Record<string, unknown>) =>
    [body.code, body.error, body.reason].filter((value): value is string => typeof value === 'string')

/** True when the answer names the step to take instead of the refused one. */
export function namesNextStep(body: unknown): boolean {
    const record = asRecord(body)
    if (NEXT_STEP_FIELDS.some((field) => record[field] != null)) return true
    return textFields(record).some((value) => NEXT_STEP_CODES.has(value))
}

/** 401 is an expired session (auth handles it), 429 a cooldown the app shows; 5xx have their own reports. */
export const isOfferedStepRefusalStatus = (status: number): boolean =>
    status >= 400 && status < 500 && status !== 401 && status !== 429

const MACHINE_CODE = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/

/**
 * The refusal's error code for the fingerprint: `code`, else a machine `error`, else the route's
 * own error sentence as a slug (resubmit and start-action answer sentences, not codes). Text with
 * a digit run, a UUID, an `@` or a URL is never copied: it could carry an id or an address.
 */
export function refusalCodeOf(body: unknown): string {
    const { code, error } = asRecord(body)
    const machine = [code, error].find(
        (value): value is string =>
            typeof value === 'string' && MACHINE_CODE.test(value) && !/\d{4}|[0-9a-f]{8}-/i.test(value)
    )
    if (machine) return machine
    if (typeof error !== 'string' || !error.trim()) return 'none'
    if (/\d{4}|@|:\/\//.test(error)) return 'unrecognised'
    return (
        error
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 64) || 'none'
    )
}

export interface OfferedStepRefusal extends OfferedStepContext {
    /** Method and route template, such as `POST /users/identity/resubmit`. Never a URL with ids. */
    route: string
    status: number
    /** The parsed response body. */
    body: unknown
}

/** One Sentry warning when the API answers 4xx to a step it offered. */
export function reportOfferedStepRefused({ step, family, route, status, body }: OfferedStepRefusal): void {
    if (!isOfferedStepRefusalStatus(status) || namesNextStep(body)) return
    const code = refusalCodeOf(body)
    Sentry.withScope((scope) => {
        scope.setLevel('warning')
        scope.setFingerprint(['offered-step-refused', route, String(status), code])
        scope.setTag('offered_step', step)
        scope.setTag('offered_step_family', family)
        scope.setTag('offered_step_status', String(status))
        scope.setTag('offered_step_code', code)
        Sentry.captureMessage(`Offered step refused: ${route} ${status} ${code}`, 'warning')
    })
}
