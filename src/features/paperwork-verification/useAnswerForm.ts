'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { saveKycAnswers } from '@/app/actions/kyc-paperwork-verification'
import { useOptionalAuth } from '@/context/authContext'
import type {
    PaperworkVerificationAnswers,
    PaperworkQuestionsFeature,
    PaperworkVerificationStep,
    PaperworkVerificationStepId,
    SaveAnswersResult,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import { draftResidenceOf, forgetSavedAnswers, keepAnswerDraft, readAnswerDraft, withAnswerDraft } from './answerDraft'
import { initialValues, maskedUntouched, stepPayload, withEmploymentStatus } from './paperworkVerification.utils'
import { captureSessionFence, type SessionFence } from '@/utils/session-fence'
import { useSessionFence } from '@/hooks/useSessionFence'

const PRESELECTED_CHOICES: Readonly<Partial<PaperworkVerificationAnswers>> = {
    annualSalary: '25k_50k',
    expectedMonthlyVolume: '1k_5k',
    sourceOfFunds: 'salary',
}

export type AnswerFormError =
    | 'retry'
    | 'invalid_body'
    | 'unknown_step'
    | 'rate_limited'
    | 'feature_not_selected'
    | 'identity_submitted'
    | 'verification_complete'
    | 'document_not_allowed'
    | 'unavailable'
    | 'existing_verification'
    | 'conflict'
    | 'session_changed'
    // the same irregular CPF again within a day of Avenia's rejection (the CPF record step only)
    | 'retry_later'
export type SaveOutcome =
    | { ok: true; next: PaperworkVerificationStepId | null }
    | {
          ok: false
          error?: AnswerFormError
          /** the form-level message shown, if any */
          formError?: AnswerFormError
          /** the server's own line for the refusal, shown in place of the form-level message */
          message?: string
          /** the step whose save failed; the steps after it were not sent */
          step?: PaperworkVerificationStepId
          /** the step the server refused, with its field error codes */
          rejected?: { step: PaperworkVerificationStepId; errors: Record<string, string> }
      }

const CONFLICTS = new Set([
    'feature_not_selected',
    'identity_submitted',
    'verification_complete',
    'document_not_allowed',
    'unavailable',
    'existing_verification',
])

export const SAVE_RETRY_DELAYS_MS = [1_000, 3_000] as const

const SESSION_CHANGED: SaveOutcome = { ok: false, error: 'session_changed', formError: 'unavailable' }

function waitForRetry(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.resolve()
    return new Promise((resolve) => {
        const onAbort = () => {
            clearTimeout(timer)
            resolve()
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort)
            resolve()
        }, ms)
        signal?.addEventListener('abort', onAbort, { once: true })
    })
}

async function saveStepsInSession(
    steps: PaperworkVerificationStep[],
    values: PaperworkVerificationAnswers,
    session: SessionFence,
    feature?: PaperworkQuestionsFeature,
    userId?: string,
    attemptId?: string
): Promise<SaveOutcome> {
    const current = session.current
    if (!current()) return SESSION_CHANGED
    let next: PaperworkVerificationStepId | null = null
    for (const step of steps) {
        if (!current()) return SESSION_CHANGED
        const payload = stepPayload(step.fields, values)
        // A saved, masked number left as it is: there is nothing to send.
        if (!Object.keys(payload).length && step.fields.some((f) => maskedUntouched(f, values))) continue
        const result = await (
            attemptId
                ? saveKycAnswers(step.id, payload, feature, session.userId ?? undefined, attemptId, current)
                : saveKycAnswers(step.id, payload, feature, session.userId ?? undefined)
        ).catch((): SaveAnswersResult => ({ kind: 'retry' }))
        if (!current()) return SESSION_CHANGED
        if (result.kind === 'invalid')
            return { ok: false, step: step.id, rejected: { step: step.id, errors: result.errors } }
        if (result.kind === 'conflict') {
            // a wait the user must sit out: the form says so and stays, nothing reloads
            if (result.code === 'retry_later') return { ok: false, formError: 'retry_later', step: step.id }
            const error = CONFLICTS.has(result.code) ? (result.code as AnswerFormError) : 'conflict'
            return { ok: false, error, formError: error, message: result.message, step: step.id }
        }
        if (result.kind === 'blocked')
            return {
                ok: false,
                ...(result.code === 'unavailable' && { error: 'unavailable' as const }),
                formError: result.code,
                step: step.id,
            }
        if (result.kind === 'retry') return { ok: false, error: 'retry', formError: 'retry', step: step.id }
        if (!attemptId) forgetSavedAnswers(userId, Object.fromEntries(step.fields.map((f) => [f.key, values[f.key]])))
        next = result.next
    }
    return { ok: true, next }
}

/** Saves the steps in the server's order, stopping at the first one it refuses. */
export async function saveSteps(
    steps: PaperworkVerificationStep[],
    values: PaperworkVerificationAnswers,
    feature?: PaperworkQuestionsFeature,
    userId?: string,
    active: () => boolean = () => true,
    attemptId?: string
): Promise<SaveOutcome> {
    const session = captureSessionFence(userId, active)
    if (session.ready) await session.ready
    return saveStepsInSession(steps, values, session, feature, userId, attemptId)
}

/**
 * Saves steps with silent backoff on transient retry outcomes (e.g. 503 busy or network failure),
 * resuming from the failing step in multi-step batches and stopping immediately on session change
 * or abort.
 */
export async function saveWithRetries(
    steps: PaperworkVerificationStep[],
    values: PaperworkVerificationAnswers,
    feature?: PaperworkQuestionsFeature,
    userId?: string,
    active: () => boolean = () => true,
    attemptId?: string,
    signal?: AbortSignal
): Promise<SaveOutcome> {
    const stillActive = () => !signal?.aborted && active()
    const session = captureSessionFence(userId, stillActive)
    if (session.ready) await session.ready
    let remaining = steps
    for (let attempt = 0; ; attempt++) {
        if (!session.current()) return SESSION_CHANGED
        const outcome = await saveStepsInSession(remaining, values, session, feature, userId, attemptId).catch(
            (): SaveOutcome => ({
                ok: false,
                error: 'retry',
                formError: 'retry',
                ...(remaining[0] && { step: remaining[0].id }),
            })
        )
        if (!session.current()) return SESSION_CHANGED
        if (outcome.ok || outcome.error !== 'retry' || attempt >= SAVE_RETRY_DELAYS_MS.length) return outcome
        if (outcome.step) {
            const failedIndex = remaining.findIndex((s) => s.id === outcome.step)
            if (failedIndex > 0) remaining = remaining.slice(failedIndex)
        }
        await waitForRetry(SAVE_RETRY_DELAYS_MS[attempt], signal)
    }
}

/**
 * The answers of the steps on screen, saved step by step in the server's
 * order. Until a step is saved its answers are also kept on the device
 * (answerDraft.ts), so a remount within the session doesn't lose them. One save
 * runs at a time, so a double tap on Continue sends one request.
 */
export function useAnswerForm(
    steps: PaperworkVerificationStep[],
    feature?: PaperworkQuestionsFeature,
    residence: string | null = null,
    /** what a background save of these steps came back with */
    returned?: { errors?: Record<string, string>; formError?: AnswerFormError; message?: string },
    useDraft = true
) {
    const user = useOptionalAuth()?.user
    const userId = user?.user.userId
    const owner = useRef(userId)
    const captureSession = useSessionFence()
    const declared = draftResidenceOf(user)
    const [values, setValues] = useState<PaperworkVerificationAnswers>(() => {
        const fields = steps.flatMap((s) => s.fields)
        const saved = useDraft ? readAnswerDraft(userId, declared) : {}
        const initial = withAnswerDraft(initialValues(fields, residence), fields, saved)
        // These choices are only initial form values. Continue submits them alongside any edits.
        for (const step of steps) {
            if (step.answered) continue
            for (const field of step.fields) {
                const preset = PRESELECTED_CHOICES[field.key]
                if (
                    field.kind === 'choice' &&
                    field.required &&
                    !field.locked &&
                    !initial[field.key] &&
                    typeof preset === 'string' &&
                    field.options?.includes(preset)
                ) {
                    initial[field.key] = preset
                }
            }
        }
        return initial
    })
    const [errors, setErrors] = useState<Record<string, string>>(() => returned?.errors ?? {})
    const [formError, setFormErrorState] = useState<AnswerFormError | null>(() => returned?.formError ?? null)
    const [formMessage, setFormMessage] = useState<string | null>(() => returned?.message ?? null)
    const setFormError = useCallback((error: AnswerFormError | null, message?: string) => {
        setFormErrorState(error)
        setFormMessage(message ?? null)
    }, [])
    const seenRejection = useRef(returned)
    useEffect(() => {
        if (!returned || returned === seenRejection.current) return
        seenRejection.current = returned
        setErrors(returned.errors ?? {})
        setFormError(returned.formError ?? null, returned.message)
    }, [returned, setFormError])
    const [saving, setSaving] = useState(false)
    const savingRef = useRef(false)
    const activeController = useRef<AbortController | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        activeController.current = controller
        return () => controller.abort()
    }, [userId])

    const change = useCallback(
        (key: string, value: string) => {
            if (owner.current !== userId) return
            const fields = steps.flatMap((s) => s.fields)
            const update = (current: PaperworkVerificationAnswers) =>
                key === 'employmentStatus' ? withEmploymentStatus(fields, current, value) : { ...current, [key]: value }
            setValues(update)
            // A status that answers the job changes the job too, so the device keeps both.
            const job = key === 'employmentStatus' && fields.some((f) => f.key === 'occupation')
            if (useDraft)
                keepAnswerDraft(
                    userId,
                    job ? { [key]: value, occupation: update(values).occupation ?? '' } : { [key]: value },
                    declared
                )
            setErrors((current) => {
                if (!(key in current)) return current
                const { [key]: _cleared, ...rest } = current
                return rest
            })
            setFormError(null)
        },
        [steps, userId, declared, values, setFormError, useDraft]
    )

    const save = useCallback(
        async (toSave: PaperworkVerificationStep[] = steps): Promise<SaveOutcome> => {
            if (savingRef.current) return { ok: false }
            const session = captureSession()
            if (!session.current() || (session.userId && session.userId !== userId) || owner.current !== userId)
                return { ok: false, error: 'session_changed', formError: 'unavailable' }
            savingRef.current = true
            setSaving(true)
            setFormError(null)
            try {
                if (session.ready) await session.ready
                if (!session.current()) return { ok: false, error: 'session_changed', formError: 'unavailable' }
                const outcome = await saveWithRetries(
                    toSave,
                    values,
                    feature,
                    userId,
                    session.current,
                    undefined,
                    activeController.current?.signal
                )
                if (!session.current()) return { ok: false, error: 'session_changed', formError: 'unavailable' }
                if (outcome.ok) setErrors({})
                if (!outcome.ok && outcome.rejected) setErrors(outcome.rejected.errors)
                if (!outcome.ok && outcome.formError) setFormError(outcome.formError, outcome.message)
                return outcome
            } finally {
                savingRef.current = false
                if (session.current()) setSaving(false)
            }
        },
        [steps, values, feature, userId, setFormError, captureSession]
    )

    return { values, errors, formError, formMessage, saving, change, save, setFormError }
}
