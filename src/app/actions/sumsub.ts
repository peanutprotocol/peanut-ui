import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import {
    type InitiateSumsubKycResponse,
    type KYCRegionIntent,
    type VerificationActionSession,
} from './types/sumsub.types'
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
    | 'residence_change_failed'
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

/** The identity-start answers useSumsubKycFlow turns into another step (offered-step-refusal.ts). */
const IDENTITY_START_FOLLOWS = [
    'feature_selection_required',
    'paperwork_verification_required',
    PIX_PROVIDER_MOVED,
    'entry',
]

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

/**
 * The backend's `error` field carries a MACHINE CODE on these routes, while
 * `userMessage` carries the prose — but older routes put developer prose in
 * `error`. So `error` is only read as a code when it matches one we know, and
 * is never shown to the user: rendering it verbatim is the raw-code outcome
 * this whole path exists to remove.
 */
const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

const errorBodyOf = (body: unknown): Record<string, unknown> => (isRecord(body) ? body : {})

const initiateSumsubDecoder = customDecoder<InitiateSumsubKycResponse>('POST /users/identity', (body) => {
    if (!isRecord(body)) return null
    if (body.token !== undefined && body.token !== null && typeof body.token !== 'string') return null
    if (body.applicantId !== undefined && body.applicantId !== null && typeof body.applicantId !== 'string') return null
    if (body.status !== undefined && typeof body.status !== 'string') return null
    if (
        body.token === undefined &&
        body.status === undefined &&
        body.session === undefined &&
        body.actionType === undefined
    ) {
        return null
    }
    return {
        token: (body.token ?? null) as string | null,
        applicantId: (body.applicantId ?? null) as string | null,
        status: body.status as InitiateSumsubKycResponse['status'],
        actionType: body.actionType as InitiateSumsubKycResponse['actionType'],
        session: body.session as InitiateSumsubKycResponse['session'],
        workflow: body.workflow as InitiateSumsubKycResponse['workflow'],
        attemptId: typeof body.attemptId === 'string' ? body.attemptId : undefined,
        sdkConfig: body.sdkConfig as InitiateSumsubKycResponse['sdkConfig'],
    }
})

const restartIdentityDecoder = customDecoder<RestartIdentityResponse>('POST /users/identity/restart', (body) => {
    if (!isRecord(body)) return null
    if (typeof body.token !== 'string' || !body.token) return null
    if (typeof body.levelName !== 'string') return null
    if (typeof body.applicantId !== 'string') return null
    // Sanitize on the way OUT as well as in. `regionIntent` is stored in the ref
    // that `refreshToken` later replays to `initiateSumsubKyc`, so an unrecognised
    // value must be dropped rather than sent back to the API.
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

const residenceChangeStartDecoder = openApiDecoder('POST /users/residence-change/start')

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

const sessionTokenDecoder = customDecoder<string>('POST /users/identity/session-token', (body) => {
    if (!isRecord(body)) return null
    if (typeof body.token !== 'string' || !body.token) return null
    return body.token
})

const verificationSessionEnvelopeDecoder = customDecoder<{ session: VerificationActionSession | null }>(
    'GET /users/identity/sessions/:id',
    (body) => {
        if (!isRecord(body)) return null
        if (body.session === undefined || body.session === null) return { session: null }
        if (
            !isRecord(body.session) ||
            typeof body.session.id !== 'string' ||
            typeof body.session.generation !== 'number' ||
            typeof body.session.state !== 'string'
        ) {
            return null
        }
        return { session: body.session as unknown as VerificationActionSession }
    }
)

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
    // `userMessage` is written for users. On a 4xx, `error` is a code or an
    // English developer string ("No provider rejection found", provider
    // names): shown verbatim it reached users untranslated and was quoted back
    // to support, so an unknown 4xx `error` falls to our own copy. Older
    // routes' 5xx prose ("try again shortly") still passes through.
    const isClientError = status >= 400 && status < 500
    const backendMessage = responseUserMessage || (terminal || isClientError ? undefined : responseError)
    // A permanent refusal keeps its code so the caller can suppress the retry,
    // AND its message — the two are not in competition.
    if (terminal) return { error: backendMessage || fallback, code: terminal }
    // Keep the recovery code when prose is absent. A frozen choice also needs
    // its document envelope when the API supplies a user-facing message.
    if (
        isClientError &&
        responseCode &&
        responseCode.trim() &&
        (!backendMessage || responseCode === 'replacement_choice_frozen')
    )
        return { error: backendMessage || fallback, code: responseCode }
    // Everything else: a backend message stays codeless, because
    // `actionErrorMessage` prefers a mapped code over the message and would
    // replace a specific explanation with generic retry copy.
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

type IdentityPost = paths['/users/identity']['post']
type IdentityBody = NonNullable<IdentityPost['requestBody']>['content']['application/json']
type IdentitySetupError = Extract<IdentityPost['responses'][503]['content']['application/json'], { code: string }>
export const QR_POOL_REFUSED = 'feature_not_open' satisfies IdentitySetupError['code']
export const QR_POOL_UNAVAILABLE = 'feature_setup_unavailable' satisfies IdentitySetupError['code']

// initiate kyc flow (using sumsub) and get websdk access token
export const initiateSumsubKyc = async (
    params?: {
        feature?: Extract<IdentityBody['feature'], 'qr'>
        /**
         * The deposit corridor the user is verifying for (a rail method code, e.g.
         * `BANK_TRANSFER_CO`). The backend reads the level, the rails and the
         * endorsement from its corridor table; `regionIntent` is the older form.
         */
        corridor?: string
        regionIntent?: KYCRegionIntent
        levelName?: string
        crossRegion?: boolean
        targetCountry?: string
        correctSession?: boolean
    },
    entryUserId?: string,
    signal?: AbortSignal
): Promise<{
    data?: InitiateSumsubKycResponse
    error?: string
    code?: SumsubActionErrorCode
    feature?: 'local' | 'bank'
    entry?: FeatureReverificationEntry
    retryAfter?: string
}> => {
    const qrPool = params?.feature === 'qr'
    const body: IdentityBody = qrPool
        ? { feature: 'qr' }
        : {
              corridor: params?.corridor,
              regionIntent: params?.regionIntent,
              levelName: params?.levelName,
              crossRegion: params?.crossRegion,
              targetCountry: params?.targetCountry,
              correctSession: params?.correctSession,
          }

    let status: number | undefined
    try {
        const response = await serverFetch('/users/identity', {
            method: 'POST',
            ...(signal && { signal, beforeDispatch: () => !signal.aborted }),
            offeredStep: qrPool
                ? { step: 'qr_unlock', family: 'qr' }
                : {
                      step: params?.correctSession ? 'identity_correction' : 'identity_start',
                      family:
                          (params?.correctSession
                              ? params.targetCountry
                              : (params?.corridor ?? params?.regionIntent)) ?? 'none',
                      follows: IDENTITY_START_FOLLOWS,
                  },
            // lets the API refuse today's start to a user it put on Smart Paperwork Verification
            headers: {
                'x-residence-format': 'compact',
                ...kycClientHeaders(),
                ...(entryUserId ? { 'x-kyc-entry-start': '1', 'x-kyc-entry-user': entryUserId } : {}),
            },
            body: JSON.stringify(body),
        })

        status = response.status
        const decoded = await decodeApiResponse(response, initiateSumsubDecoder, {
            route: '/users/identity',
            method: 'POST',
            fallbackMessage: 'Failed to initiate identity verification',
        })

        if (!decoded.ok) {
            if (decoded.kind !== 'http') {
                return { error: decoded.error, code: 'invalid_response' }
            }
            const responseJson = errorBodyOf(decoded.body)
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_session' },
                })
            if (
                qrPool &&
                ((response.status === 409 && responseJson.code === QR_POOL_REFUSED) ||
                    (response.status === 503 && responseJson.code === QR_POOL_UNAVAILABLE))
            ) {
                const retryAfter = response.status === 503 ? response.headers?.get('Retry-After') : null
                return {
                    code: responseJson.code as SumsubActionErrorCode,
                    error: stringOrUndefined(responseJson.userMessage),
                    ...(retryAfter && { retryAfter }),
                }
            }
            if (response.status === 409 && (responseJson.code ?? responseJson.error) === 'feature_selection_required') {
                return {
                    code: 'feature_selection_required',
                    ...(responseJson.feature === 'local' || responseJson.feature === 'bank'
                        ? { feature: responseJson.feature as 'local' | 'bank' }
                        : {}),
                    error: stringOrUndefined(responseJson.userMessage) || 'Choose the features to set up',
                }
            }
            return {
                ...backendOrFallback(
                    responseJson,
                    'Failed to initiate identity verification',
                    'initiate_failed',
                    response.status
                ),
                ...(responseJson.session ? { data: responseJson as unknown as InitiateSumsubKycResponse } : {}),
            }
        }

        return { data: decoded.data }
    } catch (e: unknown) {
        // A cancelled connection says nothing about whether the API committed.
        // Keep that outcome distinct so the entry flow reconciles before retry.
        if (signal?.aborted) throw signal.reason
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_session' } })
        if (signal) throw e
        return caughtError(e)
    }
}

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
    /**
     * The intent the SERVER resolved. Drive the SDK session from this, not from
     * what was asked for: the declared residence can overrule the request, and
     * `levelName` cannot stand in for it (EU and NA share `bridge-requirements`,
     * LATAM and ROW share `general`, and only EU and LATAM are multi-level).
     * Optional so a response from an older backend still parses.
     */
    regionIntent?: KYCRegionIntent
    /** Set when the restart replaced an attempt-based identity's documents. */
    attemptId?: string
    status?: string
    sdkConfig?: KycDocumentConfig
}

/**
 * Reset the user's Sumsub IDENTITY step and mint a fresh token. Used as the
 * "Verify with a different document" CTA on a Manteca rail that's blocked
 * because the user verified with a non-AR/BR document.
 */
// The intents the restart route accepts; a server action is a public endpoint,
// so anything else is dropped here rather than forwarded.
const RESTART_REGION_INTENTS: ReadonlySet<string> = new Set(['LATAM', 'ROW', 'EU', 'NA'])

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

export interface ResidenceChangeVerificationResponse {
    token: string
    levelName: string
    applicantId: string
    targetCountry: string
}

/**
 * Resume the pending residence's dedicated Applicant Action. Unlike
 * restartIdentityVerification this endpoint never resets the approved
 * applicant's IDENTITY step.
 */
export const startResidenceChangeVerification = async (
    targetCountry: string
): Promise<{
    data?: ResidenceChangeVerificationResponse
    error?: string
    code?: SumsubActionErrorCode
    cooldown?: { retryAt?: string }
}> => {
    let status: number | undefined
    try {
        const expectedTargetCountry = targetCountry.trim().toUpperCase()
        if (!/^[A-Z]{2}$/.test(expectedTargetCountry)) {
            return { error: 'Invalid residence country', code: 'residence_change_failed' }
        }
        const response = await serverFetch('/users/residence-change/start', {
            method: 'POST',
            offeredStep: {
                step: 'residence_change',
                family: expectedTargetCountry,
                follows: ['RESIDENCE_ACTION_REVIEW_PENDING'],
            },
            headers: { 'Content-Type': 'application/json', ...kycClientHeaders() },
            body: JSON.stringify({ targetCountry: expectedTargetCountry }),
        })
        status = response.status
        const decoded = await decodeApiResponse(response, residenceChangeStartDecoder, {
            route: '/users/residence-change/start',
            method: 'POST',
            fallbackMessage: 'Failed to start residence verification',
        })
        if (!decoded.ok) {
            if (decoded.kind !== 'http') {
                Sentry.captureException(new Error('Invalid KYC session response'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'residence_session' },
                })
                return { error: 'Invalid response from server', code: 'invalid_response' }
            }
            const responseJson = errorBodyOf(decoded.body)
            if (responseJson.code === 'RESIDENCE_ACTION_REVIEW_PENDING') {
                return { error: 'Residence verification is under review', code: responseJson.code }
            }
            if (response.status >= 500)
                Sentry.captureException(new Error('KYC request failed'), {
                    tags: { ...criticalFlowTags('kyc'), kyc_step: 'residence_session' },
                })
            const failure = backendOrFallback(
                responseJson,
                'Failed to start residence verification',
                'residence_change_failed',
                response.status
            )
            const retryAfterSeconds = responseJson.retryAfterSeconds
            if (typeof retryAfterSeconds !== 'number' || !Number.isFinite(retryAfterSeconds)) return failure
            const retryAt = new Date(Date.now() + Math.max(0, retryAfterSeconds) * 1000).toISOString()
            return { ...failure, cooldown: { retryAt } }
        }
        if (!decoded.data.token || !decoded.data.applicantId || decoded.data.targetCountry !== expectedTargetCountry) {
            Sentry.captureException(new Error('Invalid KYC session response'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: 'residence_session' },
            })
            return { error: 'Invalid response from server', code: 'invalid_response' }
        }
        return { data: decoded.data }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'residence_session' } })
        return caughtError(e)
    }
}

// initiate self-heal document resubmission for a provider-rejected user
export const initiateSelfHealResubmission = async (
    provider: 'BRIDGE' | 'MANTECA' | 'RAIN',
    // Optional — target a specific (e.g. future-dated advisory) Bridge requirement
    // by key. Omitted for the legacy blocking flow (current nextAction).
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
 * Exchange a hosted-verification capability action for its provider's hosted
 * URL (same POST /users/kyc/start-action endpoint as {@link startKycAction},
 * different response shape: that path mints Sumsub tokens, this one returns a
 * URL — hence its own guard). Serves both `bridge-hosted` (Bridge/Persona) and
 * `rain-hosted` (Rain's card-member portal); the key selects the provider.
 * `nothingOwed`: Bridge has nothing left to ask, so there is no page to open
 * (409 with `fallback: 'wait'`); the API has already asked Bridge for the result.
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

/**
 * Ask the API to poll the caller's Bridge customer soon (POST
 * /users/kyc/refresh): it puts the pending KYC row back on the poller's fresh
 * cadence instead of the hours-long one a months-old row sits in. Called on
 * the way back from a hosted flow: the user has just done something at the
 * vendor, and the app should reflect it within a minute, not hours. Best
 * effort by design — a missing route (an API that predates it), a rate-limit
 * answer or a network error all read as "not expedited", and the caller falls
 * back to plain refetching.
 */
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
    session?: VerificationActionSession
    levelName: string
    externalActionId?: string
    /** Sumsub had already reviewed this action: nothing to open, the backend recorded the review. */
    completed?: boolean
}

/**
 * Mint a Sumsub WebSDK token for a capability nextAction by its `key`
 * (POST /users/kyc/start-action). The capability model returns action
 * descriptors (a stable key + a registry levelKey) and never carries a token;
 * the FE posts the key here to get an unexpired token bound to the right RFI
 * level. Used by the advisory pre-empt — an already-approved user starting a
 * future-dated RFI early, where /users/identity would short-circuit on
 * "already approved" and never mint a token.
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
        const { sumsubAccessToken, session, status: actionStatus, levelName, externalActionId } = decoded.data
        if (!sumsubAccessToken && !session && actionStatus === 'completed') {
            return {
                data: {
                    levelName: levelName ?? '',
                    externalActionId,
                    completed: true,
                },
            }
        }
        if (!sumsubAccessToken && !session) {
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
                session: session as VerificationActionSession | undefined,
            },
        }
    } catch (e: unknown) {
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(e, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'action_session' } })
        return caughtError(e)
    }
}

export async function refreshVerificationSession(
    session: Pick<VerificationActionSession, 'id' | 'generation'>,
    signal?: AbortSignal
): Promise<string> {
    let status: number | undefined
    try {
        const response = await serverFetch('/users/identity/session-token', {
            method: 'POST',
            ...(signal && { signal, beforeDispatch: () => !signal.aborted }),
            headers: kycClientHeaders(),
            body: JSON.stringify({ sessionId: session.id, generation: session.generation }),
        })
        status = response.status
        const decoded = await decodeApiResponse(response, sessionTokenDecoder, {
            route: '/users/identity/session-token',
            method: 'POST',
            fallbackMessage: 'Verification session changed. Please reopen verification.',
        })
        if (!decoded.ok) throw new Error('Verification session changed. Please reopen verification.')
        return decoded.data
    } catch (error) {
        if (signal?.aborted) throw error
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'identity_session' } })
        throw error
    }
}

export async function getVerificationSession(
    id: string,
    signal?: AbortSignal
): Promise<VerificationActionSession | null> {
    let status: number | undefined
    try {
        const response = await serverFetch(`/users/identity/sessions/${encodeURIComponent(id)}`, {
            method: 'GET',
            ...(signal && { signal, beforeDispatch: () => !signal.aborted }),
            headers: kycClientHeaders(),
            cache: 'no-store',
        })
        status = response.status
        if (response.status >= 500)
            Sentry.captureException(new Error('KYC session read failed'), {
                tags: { ...criticalFlowTags('kyc'), kyc_step: 'session_read' },
            })
        if (!response.ok) return null
        const decoded = await decodeApiResponse(response, verificationSessionEnvelopeDecoder, {
            route: '/users/identity/sessions/:id',
            method: 'GET',
            fallbackMessage: 'Failed to read verification session',
        })
        return decoded.ok ? decoded.data.session : null
    } catch (error) {
        if (signal?.aborted) throw error
        if (!(status !== undefined && status >= 400 && status < 500))
            Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'session_read' } })
        throw error
    }
}
