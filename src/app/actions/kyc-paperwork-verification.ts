import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import type { OfferedStepContext } from '@/utils/offered-step-refusal'
import { savedFeaturesOutcome } from '@/utils/kyc-feature-outcome.utils'
import { customDecoder, decodeApiResponse } from '@/utils/api-decode'
import { serverFetch } from '@/utils/api-fetch'
import { isRecord } from '@/utils/is-record'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import { validSession } from './kyc-workflow'
import type { KycAttemptSession, KycFeatures, KycFeatureReports } from './types/kyc-workflow.types'
import type {
    KycCollectedDetails,
    KycPlace,
    SaveAnswersResult,
    PaperworkVerificationAnswers,
    PaperworkVerificationDocument,
    PaperworkQuestionsFeature,
    PaperworkVerificationQuestions,
    PaperworkVerificationStepId,
} from './types/kyc-paperwork-verification.types'

const featureQuery = (feature?: PaperworkQuestionsFeature, attemptId?: string) => {
    const query = new URLSearchParams()
    if (feature) query.set('feature', feature)
    if (attemptId) query.set('attemptId', attemptId)
    const search = query.toString()
    return search ? `?${search}` : ''
}

// Answers carry tax numbers and addresses: never in telemetry, never cached.
async function call(
    path: string,
    step: string,
    init?: RequestInit & { beforeDispatch?: () => boolean; offeredStep?: OfferedStepContext }
) {
    try {
        const response = await serverFetch(path, {
            ...init,
            headers: kycClientHeaders(),
            cache: 'no-store',
            redactTelemetry: true,
        })
        if (response.status >= 500) {
            Sentry.captureException(new Error('KYC request failed'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: step },
                extra: { status: response.status },
            })
        }
        return response
    } catch (error) {
        Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: step } })
        throw error
    }
}

const rawJsonDecoder = customDecoder<{ body: unknown }>('KycPaperworkBody', (body) => ({ body }))

const json = async (
    response: Response,
    route = '/users/kyc/paperwork',
    method: 'GET' | 'POST' | 'PUT' = 'GET'
): Promise<Record<string, unknown> | null> => {
    const decoded = await decodeApiResponse(response, rawJsonDecoder, {
        route,
        method,
        fallbackMessage: 'Invalid KYC paperwork response',
    })
    const value = decoded.ok ? decoded.data.body : decoded.kind === 'http' ? (decoded.body ?? null) : null
    return isRecord(value) ? value : null
}

/** A refusal's stable code; older API bodies name it `error`. */
const codeOf = (body: { code?: unknown; error?: unknown } | null): string | null => {
    const code = body?.code ?? body?.error
    return typeof code === 'string' ? code : null
}

/** The server's user-facing line for a refusal, when it sends one. */
const userMessageOf = (body: { userMessage?: unknown } | null): { message?: string } =>
    typeof body?.userMessage === 'string' && body.userMessage.trim() ? { message: body.userMessage } : {}

export async function skipProofOfAddress(): Promise<'skipped' | 'failed'> {
    try {
        const response = await call('/users/kyc/proof-of-address/skip', 'poa_skip', {
            method: 'POST',
            body: '{}',
            offeredStep: { step: 'poa_skip', family: 'bridge' },
        })
        return response.ok ? 'skipped' : 'failed'
    } catch {
        return 'failed'
    }
}

/**
 * After Sumsub's ID step: the country of the ID Sumsub recognised, when it is
 * not the picked one. Null when they match or the check cannot be read, so a
 * failed read never stops the ID check.
 */
export async function getIdentityDocumentMismatch(
    attemptId: string
): Promise<{ picked: string; recognised: string } | null> {
    try {
        const response = await call(
            `/users/kyc/attempts/${encodeURIComponent(attemptId)}/document-check`,
            'document_check'
        )
        const body = response.ok ? await json(response, '/users/kyc/attempts/:attemptId/document-check') : null
        const picked = isRecord(body?.picked) ? body.picked.issuingCountry : undefined
        const recognised = isRecord(body?.recognised) ? body.recognised.issuingCountry : undefined
        return body?.countryMismatch === true && typeof picked === 'string' && typeof recognised === 'string'
            ? { picked, recognised }
            : null
    } catch {
        return null
    }
}

/** What sign-up and verification collected, for Profile; throws when it cannot be read. */
export async function getKycDetails(): Promise<KycCollectedDetails> {
    const response = await call('/users/kyc/details', 'details_read')
    const body = response.ok ? await json(response, '/users/kyc/details') : null
    if (!body || !Array.isArray(body.heldBySumsub)) throw new Error('KYC details unavailable')
    return body as unknown as KycCollectedDetails
}

/** Places of birth to suggest; an empty list on any failure, since the typed name is accepted as it is. */
export async function searchKycPlaces(country: string, query: string): Promise<KycPlace[]> {
    try {
        const response = await call('/users/kyc/places/search', 'places_read', {
            method: 'POST',
            body: JSON.stringify({ country, query }),
        })
        const body = response.ok ? await json(response, '/users/kyc/places/search', 'POST') : null
        return Array.isArray(body?.places) ? (body.places as KycPlace[]) : []
    } catch {
        return []
    }
}

const valueKind = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)

export async function getKycQuestions(
    feature?: PaperworkQuestionsFeature,
    attemptId?: string,
    beforeDispatch?: () => boolean
): Promise<PaperworkVerificationQuestions> {
    for (let attempt = 0; attempt < 2; attempt++) {
        const response = await call(
            `/users/kyc/questions${featureQuery(feature, attemptId)}`,
            'questions_read',
            beforeDispatch ? { beforeDispatch } : undefined
        )
        if (!response.ok) {
            const body = await json(response)
            throw Object.assign(new Error('KYC questions unavailable'), {
                code: codeOf(body),
                status: response.status,
            })
        }
        const decoded = await decodeApiResponse(response, rawJsonDecoder, {
            route: '/users/kyc/questions',
            method: 'GET',
            fallbackMessage: 'Invalid KYC questions response',
        })
        const parsed = decoded.ok
        const body: unknown = decoded.ok ? decoded.data.body : undefined
        const record = isRecord(body) ? body : null
        if (record && typeof record.available === 'boolean' && Array.isArray(record.steps))
            return body as PaperworkVerificationQuestions
        // Only fixed labels are exported; the response and its values may contain KYC data.
        try {
            const contentType = response.headers?.get('content-type')?.toLowerCase() ?? ''
            Sentry.captureException(new Error('Invalid KYC questions response'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: 'questions_read' },
                extra: {
                    status: response.status,
                    contentType: contentType.includes('json')
                        ? 'json'
                        : contentType.includes('html')
                          ? 'html'
                          : contentType.startsWith('text/')
                            ? 'text'
                            : contentType
                              ? 'other'
                              : 'missing',
                    parse: parsed ? 'ok' : 'failed',
                    bodyKind: parsed ? valueKind(body) : 'unparsed',
                    availableType: record ? valueKind(record.available) : 'unavailable',
                    stepsType: record ? valueKind(record.steps) : 'unavailable',
                },
            })
        } catch {
            // A reporting failure must not change recovery.
        }
    }
    throw new Error('KYC questions unavailable')
}

/** Every outcome the screen acts on; a network failure or a 5xx is a retry, never a lost answer. */
export async function saveKycAnswers(
    step: PaperworkVerificationStepId,
    values: PaperworkVerificationAnswers,
    feature?: PaperworkQuestionsFeature,
    expectedUserId?: string,
    attemptId?: string,
    beforeDispatch?: () => boolean
): Promise<SaveAnswersResult> {
    let response: Response
    try {
        response = await call(`/users/kyc/answers/${step}${featureQuery(feature, attemptId)}`, 'step_save', {
            method: 'PUT',
            body: JSON.stringify({ values, ...(expectedUserId && { expectedUserId }) }),
            ...(beforeDispatch && { beforeDispatch }),
        })
    } catch {
        return { kind: 'retry' }
    }
    const body = await json(response, '/users/kyc/answers/:step', 'PUT')
    if (response.ok)
        return { kind: 'saved', next: (body?.next as PaperworkVerificationStepId | null | undefined) ?? null }
    if (response.status === 422 && isRecord(body?.errors))
        return { kind: 'invalid', errors: body.errors as Record<string, string> }
    const code = codeOf(body)
    if (response.status === 409 && code) return { kind: 'conflict', code, ...userMessageOf(body) }
    if (response.status === 429) return { kind: 'blocked', code: 'rate_limited' }
    if (response.status === 400)
        return {
            kind: 'blocked',
            code: codeOf(body) === 'unknown_step' ? 'unknown_step' : 'invalid_body',
        }
    if (response.status === 404) return { kind: 'blocked', code: 'unknown_step' }
    if (response.status >= 400 && response.status < 500) return { kind: 'blocked', code: 'unavailable' }
    return { kind: 'retry' }
}

export type PaperworkVerificationTokenResult =
    | { kind: 'session'; session: KycAttemptSession }
    | { kind: 'existing-verification' }
    | { kind: 'residence-not-supported' }
    | { kind: 'document-required'; message?: string }
    /** the picked document is not one the attempt offers */
    | { kind: 'document-not-allowed'; message?: string }
    | { kind: 'questions-missing'; step: PaperworkVerificationStepId | null; message?: string }
    /** the ID is already submitted or the check is over: the status has moved on */
    | { kind: 'complete'; message?: string }
    | { kind: 'failed'; message?: string }

export async function startPaperworkVerificationIdentity(
    attemptId: string,
    document?: PaperworkVerificationDocument,
    beforeDispatch?: () => boolean
): Promise<PaperworkVerificationTokenResult> {
    let response: Response
    try {
        response = await call(`/users/kyc/attempts/${encodeURIComponent(attemptId)}/token`, 'identity_session', {
            method: 'POST',
            offeredStep: {
                step: 'document_attempt',
                family: 'paperwork',
                follows: ['existing_verification', 'questions_missing'],
            },
            body: JSON.stringify({ document }),
            ...(beforeDispatch && { beforeDispatch }),
        })
    } catch {
        return { kind: 'failed' }
    }
    const body = await json(response, '/users/kyc/attempts/:attemptId/token', 'POST')
    const message = userMessageOf(body)
    const code = codeOf(body)
    if (response.status === 403 && code === 'residence_not_supported') return { kind: 'residence-not-supported' }
    if (response.status === 409) {
        if (code === 'existing_verification') return { kind: 'existing-verification' }
        if (code === 'questions_missing')
            return {
                kind: 'questions-missing',
                step: (body?.step as PaperworkVerificationStepId | null | undefined) ?? null,
                ...message,
            }
        if (code === 'document_required') return { kind: 'document-required', ...message }
        if (code === 'document_not_allowed') return { kind: 'document-not-allowed', ...message }
        if (code === 'verification_complete' || code === 'identity_submitted') return { kind: 'complete', ...message }
    }
    if (!response.ok) return { kind: 'failed', ...message }
    try {
        if (beforeDispatch && body?.attemptId !== attemptId) throw new Error('KYC session belongs to another attempt')
        return { kind: 'session', session: validSession(body as unknown as KycAttemptSession, !!document) }
    } catch (error) {
        Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_session' } })
        return { kind: 'failed' }
    }
}

export type FeatureIntentsResult =
    | { kind: 'saved' }
    | { kind: 'ready' }
    | { kind: 'action-required'; action: string }
    | { kind: 'card-application' }
    | { kind: 'refused'; feature: keyof KycFeatures; copy: string }
    | { kind: 'questions-missing'; step: PaperworkVerificationStepId | null }
    | { kind: 'failed' }

/** Saves the feature set after add-later; a feature whose answers are still missing is refused with its step. */
export async function savePaperworkVerificationFeatures(
    features: KycFeatures,
    before: KycFeatures = { qr: false, bank: false, local: false, card: false }
): Promise<FeatureIntentsResult> {
    let response: Response
    try {
        response = await call('/users/kyc-intents', 'feature_selection', {
            method: 'PUT',
            offeredStep: { step: 'feature_intent', family: 'paperwork', follows: ['questions_missing'] },
            body: JSON.stringify(features),
        })
    } catch {
        return { kind: 'failed' }
    }
    const body = await json(response, '/users/kyc-intents', 'PUT')
    if (response.ok) {
        const featuresReport = isRecord(body?.features) ? (body.features as KycFeatureReports) : undefined
        const outcome = savedFeaturesOutcome(features, before, featuresReport)
        if (outcome && 'action' in outcome) return { kind: 'action-required', action: outcome.action }
        if (outcome && 'copy' in outcome) return { kind: 'refused', ...outcome }
        const owed = (Object.keys(features) as (keyof KycFeatures)[]).find(
            (key) => features[key] && featuresReport?.[key]?.state === 'action_required'
        )
        // The card is allowed and owes only its own application (the card questions and agreement on /card).
        if (owed === 'card') return { kind: 'card-application' }
        if (owed) return { kind: 'refused', feature: owed, copy: 'supplement.unavailable' }
        if (outcome && 'ready' in outcome) return { kind: 'ready' }
        return { kind: 'saved' }
    }
    if (response.status === 409 && codeOf(body) === 'questions_missing')
        return {
            kind: 'questions-missing',
            step: (body?.step as PaperworkVerificationStepId | null | undefined) ?? null,
        }
    return { kind: 'failed' }
}
