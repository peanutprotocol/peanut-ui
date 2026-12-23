import { apiFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse, decodeApiResponseOrThrow } from '@/utils/api-decode'
import { isRecord } from '@/utils/is-record'

export type MantecaLimitIncreaseGeo = 'AR' | 'BR'
export type MantecaLimitIncreaseTriggerSource = 'user_initiated' | 'cap_block' | 'close_to_limit' | 'uif_block'
export type MantecaLimitIncreaseRequestStatus =
    | 'SENDING'
    | 'UNCONFIRMED'
    | 'PENDING_REVIEW'
    | 'APPROVED'
    | 'REJECTED'
    | 'UPLOAD_FAILED'
export type MantecaLimitIncreaseIneligibleReason =
    | 'no_active_manteca_account'
    | 'avenia_served'
    | 'pep_support_only'
    | 'provider_paused'
    | 'feature_disabled'

export interface MantecaLimitIncreaseLimits {
    currency: string
    monthlyLimit: string
    availableMonthlyLimit: string
    yearlyLimit: string
    availableYearlyLimit: string
}

export interface MantecaLimitIncreaseRequest {
    id: string
    status: MantecaLimitIncreaseRequestStatus
    createdAt: string
    decidedAt: string | null
    approvedAmount: string | null
    approvedCurrency: string | null
    failureCode: string | null
    rejectionComment: string | null
}

export interface MantecaLimitIncreaseStatusResponse {
    featureEnabled: boolean
    eligible: boolean
    ineligibleReason?: MantecaLimitIncreaseIneligibleReason
    geo: MantecaLimitIncreaseGeo | null
    limits: MantecaLimitIncreaseLimits | null
    closeToLimit: boolean
    closeToLimitTimeframe: 'MONTH' | 'YEAR' | null
    request: MantecaLimitIncreaseRequest | null
}

export interface MantecaLimitIncreaseSubmitResponse {
    id: string
    status: 'UNCONFIRMED' | 'PENDING_REVIEW'
}

export type MantecaLimitIncreaseValidationError =
    | 'invalid_files'
    | 'unreadable_pdf'
    | 'merged_file_too_large'
    | 'invalid_comment'
    | 'invalid_geo'

export type MantecaLimitIncreaseSubmitOutcome =
    | { ok: true; data: MantecaLimitIncreaseSubmitResponse }
    | { ok: false; kind: 'validation'; error: MantecaLimitIncreaseValidationError; message: string }
    | { ok: false; kind: 'ineligible'; reason: string; message: string }
    | {
          ok: false
          kind: 'conflict'
          error: 'already_in_progress' | 'too_many_pending'
          message: string
          requestId?: string
      }
    | { ok: false; kind: 'unavailable'; error: 'provider_paused' | 'provider_unavailable'; message: string }
    | { ok: false; kind: 'unknown' }

export const MANTECA_LIMIT_MAX_FILES = 8
export const MANTECA_LIMIT_MAX_FILE_BYTES = 10 * 1024 * 1024
export const MANTECA_LIMIT_MAX_TOTAL_BYTES = 25 * 1024 * 1024
export const MANTECA_LIMIT_COMMENT_MAX = 500

const SEND_TIMEOUT_MS = 90_000
const STATUS_ROUTE = 'GET /users/manteca/limit-increase'
const SUBMIT_ROUTE = 'POST /users/manteca/limit-increase'

const REQUEST_STATUSES: ReadonlySet<string> = new Set<MantecaLimitIncreaseRequestStatus>([
    'SENDING',
    'UNCONFIRMED',
    'PENDING_REVIEW',
    'APPROVED',
    'REJECTED',
    'UPLOAD_FAILED',
])

const INELIGIBLE_REASONS: ReadonlySet<string> = new Set<MantecaLimitIncreaseIneligibleReason>([
    'no_active_manteca_account',
    'avenia_served',
    'pep_support_only',
    'provider_paused',
    'feature_disabled',
])

const VALIDATION_ERRORS: ReadonlySet<string> = new Set<MantecaLimitIncreaseValidationError>([
    'invalid_files',
    'unreadable_pdf',
    'merged_file_too_large',
    'invalid_comment',
    'invalid_geo',
])

export function isMantecaLimitInProgress(status: MantecaLimitIncreaseRequestStatus | null | undefined): boolean {
    return status === 'SENDING' || status === 'UNCONFIRMED' || status === 'PENDING_REVIEW'
}

const isGeo = (value: unknown): value is MantecaLimitIncreaseGeo => value === 'AR' || value === 'BR'
const isNullableString = (value: unknown): value is string | null => value === null || typeof value === 'string'

function parseLimits(value: unknown): MantecaLimitIncreaseLimits | null {
    if (!isRecord(value)) return null
    const { currency, monthlyLimit, availableMonthlyLimit, yearlyLimit, availableYearlyLimit } = value
    if (
        typeof currency !== 'string' ||
        typeof monthlyLimit !== 'string' ||
        typeof availableMonthlyLimit !== 'string' ||
        typeof yearlyLimit !== 'string' ||
        typeof availableYearlyLimit !== 'string'
    ) {
        return null
    }
    return { currency, monthlyLimit, availableMonthlyLimit, yearlyLimit, availableYearlyLimit }
}

function parseRequest(value: unknown): MantecaLimitIncreaseRequest | null {
    if (!isRecord(value)) return null
    if (typeof value.id !== 'string' || typeof value.status !== 'string' || !REQUEST_STATUSES.has(value.status)) {
        return null
    }
    if (
        typeof value.createdAt !== 'string' ||
        !isNullableString(value.decidedAt) ||
        !isNullableString(value.approvedAmount) ||
        !isNullableString(value.approvedCurrency) ||
        !isNullableString(value.failureCode) ||
        !isNullableString(value.rejectionComment)
    ) {
        return null
    }
    return {
        id: value.id,
        status: value.status as MantecaLimitIncreaseRequestStatus,
        createdAt: value.createdAt,
        decidedAt: value.decidedAt,
        approvedAmount: value.approvedAmount,
        approvedCurrency: value.approvedCurrency,
        failureCode: value.failureCode,
        rejectionComment: value.rejectionComment,
    }
}

export function parseMantecaLimitIncreaseStatus(body: unknown): MantecaLimitIncreaseStatusResponse | null {
    if (!isRecord(body)) return null
    if (
        typeof body.featureEnabled !== 'boolean' ||
        typeof body.eligible !== 'boolean' ||
        typeof body.closeToLimit !== 'boolean'
    ) {
        return null
    }
    if (body.geo !== null && !isGeo(body.geo)) return null
    if (
        body.closeToLimitTimeframe !== null &&
        body.closeToLimitTimeframe !== 'MONTH' &&
        body.closeToLimitTimeframe !== 'YEAR'
    ) {
        return null
    }
    const limits = body.limits === null ? null : parseLimits(body.limits)
    if (body.limits !== null && !limits) return null
    const request = body.request === null ? null : parseRequest(body.request)
    if (body.request !== null && !request) return null

    const ineligibleReason =
        typeof body.ineligibleReason === 'string' && INELIGIBLE_REASONS.has(body.ineligibleReason)
            ? (body.ineligibleReason as MantecaLimitIncreaseIneligibleReason)
            : undefined

    return {
        featureEnabled: body.featureEnabled,
        eligible: body.eligible,
        ...(ineligibleReason ? { ineligibleReason } : {}),
        geo: body.geo,
        limits,
        closeToLimit: body.closeToLimit,
        closeToLimitTimeframe: body.closeToLimitTimeframe,
        request,
    }
}

const STATUS_DECODER = customDecoder<MantecaLimitIncreaseStatusResponse>(STATUS_ROUTE, parseMantecaLimitIncreaseStatus)

const SUBMIT_DECODER = customDecoder<MantecaLimitIncreaseSubmitResponse>(SUBMIT_ROUTE, (body) => {
    if (!isRecord(body) || typeof body.id !== 'string') return null
    if (body.status !== 'UNCONFIRMED' && body.status !== 'PENDING_REVIEW') return null
    return { id: body.id, status: body.status }
})

const DISABLED_FALLBACK = (geo?: MantecaLimitIncreaseGeo): MantecaLimitIncreaseStatusResponse => ({
    featureEnabled: false,
    eligible: false,
    ineligibleReason: 'feature_disabled',
    geo: geo ?? null,
    limits: null,
    closeToLimit: false,
    closeToLimitTimeframe: null,
    request: null,
})

/**
 * `GET /users/manteca/limit-increase` — returns eligibility, monthly/yearly limits,
 * proactive close-to-limit flag, and latest limit-increase request state.
 * Falls back to `featureEnabled: false` on 404 so UI deploys safely ahead of the API.
 */
export async function getMantecaLimitIncreaseStatus(
    geo?: MantecaLimitIncreaseGeo
): Promise<MantecaLimitIncreaseStatusResponse> {
    const path = geo ? `/users/manteca/limit-increase?geo=${geo}` : '/users/manteca/limit-increase'
    const response = await apiFetch(path, { method: 'GET' })
    if (response.status === 404) {
        return DISABLED_FALLBACK(geo)
    }
    return decodeApiResponseOrThrow(response, STATUS_DECODER, {
        route: STATUS_ROUTE,
        fallbackMessage: 'Could not load limit increase status',
    })
}

export interface SubmitMantecaLimitIncreaseInput {
    geo?: MantecaLimitIncreaseGeo
    triggerSource?: MantecaLimitIncreaseTriggerSource
    userComment?: string
    files: readonly File[]
}

/**
 * `POST /users/manteca/limit-increase` — multipart upload of 1–8 proof-of-funds files.
 * Multipart cannot cross the native HTTP bridge (`native-http.ts`), so `apiFetch` takes
 * WebView fetch automatically when given `FormData`.
 */
export async function submitMantecaLimitIncrease(
    input: SubmitMantecaLimitIncreaseInput
): Promise<MantecaLimitIncreaseSubmitOutcome> {
    const body = new FormData()
    if (input.geo) body.append('geo', input.geo)
    if (input.triggerSource) body.append('triggerSource', input.triggerSource)
    const trimmedComment = input.userComment?.trim()
    if (trimmedComment) body.append('userComment', trimmedComment)
    for (const file of input.files) {
        body.append('files', file, file.name)
    }

    let response: Response
    try {
        response = await apiFetch('/users/manteca/limit-increase', {
            method: 'POST',
            body,
            timeoutMs: SEND_TIMEOUT_MS,
        })
    } catch {
        return { ok: false, kind: 'unknown' }
    }

    const decoded = await decodeApiResponse(response, SUBMIT_DECODER, {
        route: SUBMIT_ROUTE,
        method: 'POST',
        fallbackMessage: 'Could not upload your document',
    })
    if (decoded.ok) {
        return { ok: true, data: decoded.data }
    }
    if (decoded.kind !== 'http') {
        return { ok: false, kind: 'unknown' }
    }

    const { status, body: payload } = decoded
    const message = isRecord(payload) && typeof payload.message === 'string' ? payload.message : ''
    const errorCode = isRecord(payload) && typeof payload.error === 'string' ? payload.error : ''

    if (status === 400) {
        const error: MantecaLimitIncreaseValidationError = VALIDATION_ERRORS.has(errorCode)
            ? (errorCode as MantecaLimitIncreaseValidationError)
            : 'invalid_files'
        return { ok: false, kind: 'validation', error, message }
    }
    if (status === 403) {
        const reason = isRecord(payload) && typeof payload.reason === 'string' ? payload.reason : 'ineligible'
        return { ok: false, kind: 'ineligible', reason, message }
    }
    if (status === 409) {
        const error = errorCode === 'too_many_pending' ? 'too_many_pending' : 'already_in_progress'
        const requestId = isRecord(payload) && typeof payload.requestId === 'string' ? payload.requestId : undefined
        return { ok: false, kind: 'conflict', error, message, ...(requestId ? { requestId } : {}) }
    }
    if (status === 503) {
        const error = errorCode === 'provider_paused' ? 'provider_paused' : 'provider_unavailable'
        return { ok: false, kind: 'unavailable', error, message }
    }

    return { ok: false, kind: 'unknown' }
}
