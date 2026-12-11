import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { type KYCRegionIntent } from './types/sumsub.types'
import { serverFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse, openApiDecoder } from '@/utils/api-decode'
import { isRecord } from '@/utils/is-record'
import { API_ERROR_CODES } from '@/services/api-error'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import { featureReverificationConflict } from '@/utils/kyc-reverification'
import type { FeatureReverificationEntry } from './types/kyc-reverification.types'
import type { paths } from '@/types/api.generated'
import type { KycDocumentConfig, KycReplacementChoices } from './types/kyc-workflow.types'

/**
 * Stable discriminant for the English fallback errors below. Server actions
 * can't run next-intl, so alongside the prose they return a `code` the client
 * translates (see useSumsubKycFlow). Coded 4xx refusals retain their backend discriminant even when there is no
 * `userMessage`; codes this client knows select localized recovery copy.
 * Codeless backend prose remains display-ready fallback copy.
 */
export type SumsubActionErrorCode =
    // Preserve new backend discriminants even before this client can translate them.
    | (string & Record<never, never>)
    | 'feature_selection_required'
    // the user is on Smart Paperwork Verification: /verify starts their check, never this route
    | 'paperwork_verification_required'
    | 'residence_not_supported'
    | 'kyc_client_update_required'
    // Permanent refusals the backend names in its `error` field. A retry sends
    // the identical request and gets the identical answer, so callers must
    // suppress their retry CTA on these.
    | 'target_country_required'
    | 'unsupported_target_country'
    | 'manteca_us_nationality_restricted'
    // The residence rule closing the bank rails (api#1738). The backend sends
    // these in `code`, beside a `userMessage`; the client localizes them from
    // the capability reason catalog (identity.reasons).
    | 'uk_resident_blocked'
    | 'residence_bank_restricted'
    | 'initiate_failed'
    | 'restart_failed'
    | 'resubmit_failed'
    // resubmit found no provider request to answer (404): a retry cannot find one either
    | 'resubmit_unavailable'
    | 'start_action_failed'
    // start-action refused a supplement the gate no longer asks for; `fallback` names the step instead
    | 'supplement_not_required'
    // a provider asks for a new ID: the identity restart collects it, never a raw upload (`fallback`)
    | 'restart_identity'
    // a Manteca session for Brazil, refused because the user's Pix moved to another provider (409)
    | typeof API_ERROR_CODES.PIX_PROVIDER_MOVED
    | 'invalid_response'
    | 'unexpected'

const PIX_PROVIDER_MOVED = API_ERROR_CODES.PIX_PROVIDER_MOVED

interface SumsubActionError {
    error: string
    code?: SumsubActionErrorCode
    entry?: FeatureReverificationEntry
}

/** Permanent refusals. These have no catalog entry, so classifying one never
 *  displaces the backend's own explanation. */
const TERMINAL_ACTION_CODES = new Set<string>([
    'target_country_required',
    'unsupported_target_country',
    'manteca_us_nationality_restricted',
    'uk_resident_blocked',
    'residence_bank_restricted',
    'residence_not_supported',
    'kyc_client_update_required',
])

/** True when the result is a refusal no retry can change. */
export const isTerminalActionCode = (code?: SumsubActionErrorCode): boolean => !!code && TERMINAL_ACTION_CODES.has(code)

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

const errorBodyOf = (body: unknown): Record<string, unknown> => (isRecord(body) ? body : {})

const RESTART_REGION_INTENTS: ReadonlySet<string> = new Set(['LATAM', 'ROW', 'EU', 'NA'])

const restartIdentityDecoder = customDecoder<RestartIdentityResponse>('POST /users/identity/restart', (body) => {
    if (!isRecord(body)) return null
    if (typeof body.token !== 'string' || !body.token) return null
    if (typeof body.levelName !== 'string') return null
    if (typeof body.applicantId !== 'string') return null
    const resolved = body.regionIntent
    const regionIntent =
        typeof resolved === 'string' && RESTART_REGION_INTENTS.has(resolved) ? (resolved as KYCRegionIntent) : undefined
    return {
        ...(body as unknown as RestartIdentityResponse),
        token: body.token,
        levelName: body.levelName,
        applicantId: body.applicantId,
        regionIntent,
    }
})

const selfHealResubmissionDecoder = customDecoder<SelfHealResubmissionResponse>(
    'POST /users/identity/resubmit',
    (body) => {
        if (!isRecord(body)) return null
        if (typeof body.token !== 'string' || !body.token) return null
        if (typeof body.applicantId !== 'string' || !body.applicantId) return null
        return body as unknown as SelfHealResubmissionResponse
    }
)

const startKycActionDecoder = openApiDecoder('POST /users/kyc/start-action')
const kycRefreshDecoder = openApiDecoder('POST /users/kyc/refresh')

const terminalCodeOf = (responseJson: Record<string, unknown>): SumsubActionErrorCode | undefined =>
    [responseJson.code, responseJson.error].find(
        (value): value is SumsubActionErrorCode => typeof value === 'string' && TERMINAL_ACTION_CODES.has(value)
    )

const backendOrFallback = (
    responseJson: Record<string, unknown>,
    fallback: string,
    code: SumsubActionErrorCode,
    status: number
): SumsubActionError => {
    const reverification = featureReverificationConflict(status, responseJson)
    if (reverification)
        return { error: reverification.userMessage, code: reverification.code, entry: reverification.entry }
    const responseCode = stringOrUndefined(responseJson.code)
    const responseError = stringOrUndefined(responseJson.error)
    const responseUserMessage = stringOrUndefined(responseJson.userMessage)
    // Manteca no longer opens Brazil for this user: their Pix moved (409). The caller sends them to the Pix flow.
    if (responseCode === PIX_PROVIDER_MOVED) return { error: responseUserMessage || fallback, code: PIX_PROVIDER_MOVED }
    if (status === 409 && (responseCode ?? responseError) === 'paperwork_verification_required')
        return {
            code: 'paperwork_verification_required',
            error: responseUserMessage || 'Continue your verification in the app',
        }
    const terminal = terminalCodeOf(responseJson)
    const isClientError = status >= 400 && status < 500
    const backendMessage = responseUserMessage || (terminal || isClientError ? undefined : responseError)
    if (terminal) return { error: backendMessage || fallback, code: terminal }
    if (
        isClientError &&
        responseCode &&
        responseCode.trim() &&
        (!backendMessage || responseCode === 'replacement_choice_frozen')
    )
        return { error: backendMessage || fallback, code: responseCode }
    if (!backendMessage) return { error: fallback, code }
    return { error: backendMessage }
}

/** Resubmit and start-action answer a provider's ID request with the identity restart redirect. */
const restartIdentityRedirect = (
    failure: SumsubActionError,
    responseJson: { code?: unknown; requiredAction?: unknown; reasonCode?: unknown }
) =>
    responseJson.code === 'RESTART_IDENTITY' || responseJson.requiredAction === 'RESTART_IDENTITY'
        ? {
              ...failure,
              code: 'restart_identity' as const,
              fallback: 'restart-identity' as const,
              ...(typeof responseJson.reasonCode === 'string' ? { reason: responseJson.reasonCode } : {}),
          }
        : null

const caughtError = (e: unknown): SumsubActionError =>
    e instanceof Error ? { error: e.message } : { error: 'An unexpected error occurred', code: 'unexpected' }

export interface SelfHealResubmissionResponse {
    token: string
    applicantId: string
    actionId: string
    externalActionId: string
    requiredAction: 'REUPLOAD_ADDRESS_PROOF' | 'CONTACT_SUPPORT' | 'RAIN_DOCUMENT'
    userMessage: string
    attempt: number
    maxAttempts: number
}

export interface RestartIdentityResponse {
    token: string
    levelName: string
    applicantId: string
    regionIntent?: KYCRegionIntent
    /** Set when the restart replaced an attempt-based identity's documents. */
    attemptId?: string
    status?: string
    sdkConfig?: KycDocumentConfig
}

/**
 * Reset the user's Sumsub IDENTITY step and mint a fresh token for Smart Paperwork
 * document replacement (called by `startKycDocumentReplacement` in `kyc-workflow.ts`).
 */
export const restartIdentityVerification = async (
    regionIntent?: KYCRegionIntent,
    replacement?: KycReplacementChoices,
    beforeDispatch?: () => boolean
): Promise<{
    data?: RestartIdentityResponse
    error?: string
    code?: SumsubActionErrorCode
    cooldown?: { retryAt?: string }
    document?: { type: string; issuingCountry: string }
}> => {
    let status: number | undefined
    try {
        const intent = regionIntent && RESTART_REGION_INTENTS.has(regionIntent) ? regionIntent : undefined
        const response = await serverFetch('/users/identity/restart', {
            method: 'POST',
            ...(beforeDispatch && { beforeDispatch }),
            offeredStep: { step: 'identity_restart', family: intent ?? 'none', follows: ['replacement_choice_frozen'] },
            headers: { 'Content-Type': 'application/json', 'x-residence-format': 'compact', ...kycClientHeaders() },
            body: JSON.stringify({ ...(intent && { regionIntent: intent }), ...(replacement && { replacement }) }),
        })
        status = response.status
        const decoded = await decodeApiResponse(response, restartIdentityDecoder, {
            route: '/users/identity/restart',
            method: 'POST',
            fallbackMessage: 'Failed to restart identity verification',
        })
        if (!decoded.ok) {
            if (decoded.kind !== 'http') {
                return { error: decoded.error, code: 'invalid_response' }
            }
            const responseJson = errorBodyOf(decoded.body)
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_restart' },
                })
            const failure = backendOrFallback(
                responseJson,
                'Failed to restart identity verification',
                'restart_failed',
                response.status
            )
            if (response.status !== 429) {
                const document = isRecord(responseJson.document) ? responseJson.document : undefined
                return {
                    ...failure,
                    ...(failure.code === 'replacement_choice_frozen' &&
                        document &&
                        typeof document.type === 'string' &&
                        typeof document.issuingCountry === 'string' && {
                            document: { type: document.type, issuingCountry: document.issuingCountry },
                        }),
                }
            }
            const rawRetryAt = responseJson.retryAt
            const retryAfter = response.headers?.get('retry-after')
            const retryAfterMs = retryAfter
                ? /^\d+$/.test(retryAfter)
                    ? Date.now() + Number(retryAfter) * 1000
                    : Date.parse(retryAfter)
                : NaN
            const retryAt =
                typeof rawRetryAt === 'string' && Number.isFinite(Date.parse(rawRetryAt))
                    ? new Date(rawRetryAt).toISOString()
                    : Number.isFinite(retryAfterMs)
                      ? new Date(retryAfterMs).toISOString()
                      : undefined
            return { ...failure, cooldown: { retryAt } }
        }
        return { data: decoded.data }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_restart' } })
        return caughtError(e)
    }
}

// initiate self-heal document resubmission for a provider-rejected user
export const initiateSelfHealResubmission = async (
    provider: 'BRIDGE' | 'MANTECA' | 'RAIN',
    requirementKey?: string
): Promise<{
    data?: SelfHealResubmissionResponse
    error?: string
    code?: SumsubActionErrorCode
    /** `restart-identity` when the provider asks for a new ID; `reason` is its reason code. */
    fallback?: SupplementFallback
    reason?: string
}> => {
    let status: number | undefined
    try {
        const response = await serverFetch('/users/identity/resubmit', {
            method: 'POST',
            offeredStep: { step: 'resubmit', family: provider, follows: ['RESTART_IDENTITY'] },
            headers: kycClientHeaders(),
            body: JSON.stringify({ provider, ...(requirementKey ? { requirementKey } : {}) }),
        })

        status = response.status
        const decoded = await decodeApiResponse(response, selfHealResubmissionDecoder, {
            route: '/users/identity/resubmit',
            method: 'POST',
            fallbackMessage: 'Failed to initiate document resubmission',
        })

        if (!decoded.ok) {
            if (decoded.kind !== 'http') {
                Sentry.captureException(new Error('Invalid KYC session response'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_resubmit' },
                })
                return { error: 'Invalid response from server', code: 'invalid_response' }
            }
            const responseJson = errorBodyOf(decoded.body)
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_resubmit' },
                })
            const failure = backendOrFallback(
                responseJson,
                'Failed to initiate document resubmission',
                response.status === 404 ? 'resubmit_unavailable' : 'resubmit_failed',
                response.status
            )
            return restartIdentityRedirect(failure, responseJson) ?? failure
        }

        return { data: decoded.data }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_resubmit' } })
        return caughtError(e)
    }
}

/**
 * Exchange a hosted-verification capability action for its provider's hosted URL
 * (POST /users/kyc/start-action for `bridge-hosted` and `rain-hosted`).
 */
export const startHostedVerification = async (
    key: 'bridge-hosted' | 'rain-hosted' = 'bridge-hosted'
): Promise<{ url?: string; error?: string; nothingOwed?: true }> => {
    let status: number | undefined
    try {
        const response = await serverFetch('/users/kyc/start-action', {
            method: 'POST',
            headers: kycClientHeaders(),
            body: JSON.stringify({ key }),
            offeredStep: { step: 'hosted_verification', family: key, follows: ['fallback'] },
        })
        status = response.status
        const decoded = await decodeApiResponse(response, startKycActionDecoder, {
            route: '/users/kyc/start-action',
            method: 'POST',
            fallbackMessage: 'Failed to start verification',
        })
        if (!decoded.ok) {
            if (decoded.kind !== 'http') {
                Sentry.captureException(new Error('Invalid KYC session response'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'hosted_session' },
                })
                return { error: 'Invalid response from server' }
            }
            const responseJson = errorBodyOf(decoded.body)
            if (response.status === 409 && responseJson.fallback === 'wait') return { nothingOwed: true }
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'hosted_session' },
                })
            return {
                error:
                    stringOrUndefined(responseJson.userMessage) ||
                    stringOrUndefined(responseJson.error) ||
                    'Failed to start verification',
            }
        }
        if (!decoded.data.verificationUrl) {
            Sentry.captureException(new Error('Invalid KYC session response'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: 'hosted_session' },
            })
            return { error: 'Invalid response from server' }
        }
        return { url: decoded.data.verificationUrl }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'hosted_session' } })
        return { error: e instanceof Error ? e.message : 'An unexpected error occurred' }
    }
}

type KycRefreshResponse = paths['/users/kyc/refresh']['post']['responses'][200]['content']['application/json']

export const refreshKycState = async (): Promise<KycRefreshResponse> => {
    try {
        const response = await serverFetch('/users/kyc/refresh', { method: 'POST', headers: kycClientHeaders() })
        if (!response.ok) return { expedited: false }
        const decoded = await decodeApiResponse(response, kycRefreshDecoder, {
            route: '/users/kyc/refresh',
            method: 'POST',
            fallbackMessage: 'Failed to refresh KYC state',
        })
        return { expedited: decoded.ok && decoded.data.expedited === true }
    } catch {
        return { expedited: false }
    }
}

/** The step start-action or resubmit names instead of the one asked for: a supplement no longer needed, or a new ID. */
export type SupplementFallback = 'contact-support' | 'restart-identity' | 'wait'
const SUPPLEMENT_FALLBACKS = new Set<string>(['contact-support', 'restart-identity', 'wait'])

export interface StartKycActionResponse {
    token?: string
    levelName: string
    externalActionId?: string
    /** Sumsub had already reviewed this action: nothing to open, the backend recorded the review. */
    completed?: boolean
}

/**
 * Mint a Sumsub WebSDK token for a capability nextAction by its `key`
 * (POST /users/kyc/start-action).
 */
export const startKycAction = async (
    key: string
): Promise<{
    data?: StartKycActionResponse
    error?: string
    code?: SumsubActionErrorCode
    reason?: string
    fallback?: SupplementFallback
    entry?: FeatureReverificationEntry
}> => {
    let status: number | undefined
    try {
        const response = await serverFetch('/users/kyc/start-action', {
            method: 'POST',
            headers: kycClientHeaders(),
            body: JSON.stringify({ key }),
            offeredStep: {
                step: 'start_action',
                family: key.split(':')[0],
                follows: ['fallback', 'entry', 'RESTART_IDENTITY'],
            },
        })
        status = response.status
        const decoded = await decodeApiResponse(response, startKycActionDecoder, {
            route: '/users/kyc/start-action',
            method: 'POST',
            fallbackMessage: 'Failed to start verification',
        })
        if (!decoded.ok) {
            if (decoded.kind !== 'http') {
                Sentry.captureException(new Error('Invalid KYC session response'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'action_session' },
                })
                return { error: 'Invalid response from server', code: 'invalid_response' }
            }
            const responseJson = errorBodyOf(decoded.body)
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'action_session' },
                })
            const failure = backendOrFallback(
                responseJson,
                'Failed to start verification',
                'start_action_failed',
                response.status
            )
            const restart = restartIdentityRedirect(failure, responseJson)
            if (restart) return restart
            if (response.status === 409 && responseJson.error === 'supplement_changed')
                return { ...failure, code: 'supplement_changed' }
            if (response.status !== 409 || responseJson.error !== 'supplement_not_required') return failure
            const { reason, fallback } = responseJson
            return {
                ...failure,
                code: 'supplement_not_required',
                ...(typeof reason === 'string' ? { reason } : {}),
                ...(typeof fallback === 'string' && SUPPLEMENT_FALLBACKS.has(fallback)
                    ? { fallback: fallback as SupplementFallback }
                    : {}),
            }
        }
        const { sumsubAccessToken, status: actionStatus, levelName, externalActionId, session } = decoded.data
        if (!sumsubAccessToken && actionStatus === 'completed') {
            return {
                data: {
                    levelName: levelName ?? '',
                    externalActionId,
                    completed: true,
                },
            }
        }
        if (!sumsubAccessToken && session) {
            if (session.state === 'COMPLETED' || session.state === 'APPROVED') {
                return {
                    data: {
                        levelName: levelName ?? '',
                        externalActionId: externalActionId ?? session.externalActionId,
                        completed: true,
                    },
                }
            }
            if (session.state === 'BLOCKED' || session.state === 'CORRECTION_REQUIRED') {
                return {
                    error: 'Contact support to finish setting up your local bank account.',
                    code: 'start_action_failed',
                    reason:
                        session.state === 'CORRECTION_REQUIRED'
                            ? 'manteca_action_correction_required'
                            : 'manteca_action_expired',
                    fallback: 'contact-support',
                }
            }
            return {
                error: 'Verification is being processed. Please try again shortly.',
                code: 'verification_processing',
                fallback: 'wait',
            }
        }
        if (!sumsubAccessToken) {
            Sentry.captureException(new Error('Invalid KYC session response'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: 'action_session' },
            })
            return { error: 'Invalid response from server', code: 'invalid_response' }
        }
        return {
            data: {
                token: sumsubAccessToken,
                levelName: levelName ?? '',
                externalActionId,
            },
        }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'action_session' } })
        return caughtError(e)
    }
}
