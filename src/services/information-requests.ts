import type {
    PaperworkVerificationField,
    PaperworkVerificationFieldKind,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import type { FeatureReport, FeatureReportEntry } from '@/types/capabilities'
import { apiFetch } from '@/utils/api-fetch'
import { customDecoder, decodeApiResponse, decodeApiResponseOrThrow } from '@/utils/api-decode'
import { bool, finite, list, narrow, nullable, optional, record, text } from '@/utils/json-shape'
import { kycClientHeaders } from '@/utils/kyc-client-headers'
import {
    INFORMATION_REQUEST_STATES,
    INFORMATION_REQUEST_TEMPLATES,
    type AnswerKind,
    type AnswerProblem,
    type InformationRequest,
    type InformationRequestItem,
    type InformationRequestState,
    type InformationRequestSubmission,
    type InformationRequestSummary,
    type InformationRequestTemplate,
    type ItemAnswer,
    type SendOutcome,
} from './information-requests.types'

/**
 * The one module that speaks the information-request contract (mono projects/bridge-rfis.md 3.4 and
 * 3.5, and the phase 3 API plan): it reads `capabilities.informationRequests`, puts each request on the
 * accounts of its provider, reads one request, and sends the answers. A change of the contract changes
 * this file and `information-requests.types.ts` only.
 */

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const isState = (value: unknown): value is InformationRequestState =>
    (INFORMATION_REQUEST_STATES as readonly unknown[]).includes(value)

const templateOf = (value: unknown): InformationRequestTemplate =>
    (INFORMATION_REQUEST_TEMPLATES as readonly unknown[]).includes(value)
        ? (value as InformationRequestTemplate)
        : 'other'

/** One summary, or null when this build cannot read it (a state or a provider a newer API added). */
function summaryOf(entry: unknown): InformationRequestSummary | null {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !isState(entry.state)) return null
    if (entry.provider !== 'bridge') return null
    if (entry.deadline !== undefined && entry.deadline !== null && typeof entry.deadline !== 'string') return null
    return {
        id: entry.id,
        provider: 'bridge',
        state: entry.state,
        deadline: typeof entry.deadline === 'string' ? entry.deadline : null,
        onExpiry: entry.onExpiry === 'pause_account' ? 'pause_account' : 'close_request',
        itemCount: typeof entry.itemCount === 'number' ? entry.itemCount : 0,
        ...(typeof entry.since === 'string' && { since: entry.since }),
    }
}

/**
 * `capabilities.informationRequests`, read leniently: `/users/me` must never fail over it, so an entry
 * this build cannot read is left out, and the account keeps the word its own entry gives.
 */
export function readInformationRequests(capabilities: unknown): InformationRequestSummary[] {
    const raw = isRecord(capabilities) ? capabilities.informationRequests : undefined
    if (!Array.isArray(raw)) return []
    return raw.map(summaryOf).filter((summary): summary is InformationRequestSummary => summary !== null)
}

/** The request a screen shows when several exist: one the user can answer, then one being prepared. */
const PRIORITY: Readonly<Record<InformationRequestState, number>> = { open: 0, preparing: 1, in_review: 2 }

export function leadingRequest(requests: readonly InformationRequestSummary[]): InformationRequestSummary | undefined {
    return [...requests].sort((a, b) => PRIORITY[a.state] - PRIORITY[b.state])[0]
}

/**
 * The bank accounts' entries with the request on them. A request is about the user's customer at its
 * provider (Bridge), so it holds every bank account that provider opens; the local transfers, the card
 * and QR payments have other providers. An entry that names another provider keeps its own word, and
 * `statusWord` decides which words the request replaces. An older API names no provider on the bank
 * entries: those accounts are Bridge's.
 */
export function withInformationRequests(
    report: FeatureReport | undefined,
    requests: readonly InformationRequestSummary[]
): FeatureReport | undefined {
    if (!report) return report
    const held = (entry: FeatureReportEntry): FeatureReportEntry => {
        const provider = entry.provider ?? 'bridge'
        const request = leadingRequest(requests.filter((candidate) => candidate.provider === provider))
        return request ? { ...entry, informationRequest: request } : entry
    }
    return {
        ...report,
        bank: {
            ...held(report.bank),
            accounts: Object.fromEntries(
                Object.entries(report.bank.accounts).map(([currency, entry]) => [currency, held(entry)])
            ),
        },
    }
}

const FIELD = record({
    key: text,
    kind: text,
    required: bool,
    value: optional(nullable(text)),
})
const ITEM = record({
    id: text,
    template: text,
    question: text,
    answerKinds: list(text),
    fields: optional(list(FIELD)),
    maxFiles: optional(nullable(finite)),
})
const REQUEST = record({
    id: text,
    provider: text,
    state: text,
    deadline: optional(nullable(text)),
    onExpiry: text,
    itemCount: finite,
    version: text,
    items: list(ITEM),
    submission: nullable(record({ status: text, reason: optional(text), at: text })),
    since: optional(text),
    residence: optional(nullable(text)),
})
type RawField = Omit<PaperworkVerificationField, 'kind' | 'value'> & {
    kind: string
    value?: string | null
}
type RequestBody = {
    id: string
    provider: string
    state: string
    deadline?: string | null
    onExpiry: string
    itemCount: number
    since?: string
    version: string
    items: {
        id: string
        template: string
        question: string
        answerKinds: string[]
        fields?: RawField[]
        maxFiles?: number | null
    }[]
    submission: { status: string; reason?: string; at: string } | null
    residence?: string | null
}

const ANSWER_KINDS: readonly AnswerKind[] = ['text', 'document', 'fields']
const FIELD_KINDS: ReadonlySet<string> = new Set<PaperworkVerificationFieldKind>([
    'choice',
    'select',
    'occupation',
    'country',
    'place',
    'text',
    'phone',
    'taxId',
    'toggle',
])
const SUBMISSION_STATUSES: readonly InformationRequestSubmission['status'][] = [
    'sending',
    'unconfirmed',
    'accepted',
    'rejected',
]
const SUBMISSION_REASONS: readonly NonNullable<InformationRequestSubmission['reason']>[] = [
    'refused',
    'provider_error',
    'not_received',
]

function submissionOf(body: RequestBody['submission']): InformationRequestSubmission | null {
    const status = SUBMISSION_STATUSES.find((known) => known === body?.status)
    if (!body || !status) return null
    const reason = SUBMISSION_REASONS.find((known) => known === body.reason)
    return { status, at: body.at, ...(reason && { reason }) }
}

/**
 * The request as the flow shows it. An item that asks for an answer kind this build cannot take is left
 * out; the API sends such an item to ops, so this is a guard, not a path.
 */
function requestOf(body: RequestBody): InformationRequest | null {
    const summary = summaryOf(body)
    if (!summary) return null
    const items = body.items.flatMap((item): InformationRequestItem[] => {
        const answerKinds = ANSWER_KINDS.filter((kind) => item.answerKinds.includes(kind))
        if (!answerKinds.length || answerKinds.length !== item.answerKinds.length) return []
        if (answerKinds.includes('fields')) {
            if (!item.fields?.length || !item.fields.every((field) => FIELD_KINDS.has(field.kind))) return []
        }
        const fields = answerKinds.includes('fields')
            ? item.fields!.map(
                  (field): PaperworkVerificationField => ({
                      ...field,
                      kind: field.kind as PaperworkVerificationFieldKind,
                      value: field.value ?? null,
                  })
              )
            : undefined
        const maxFiles =
            typeof item.maxFiles === 'number' && Number.isInteger(item.maxFiles) && item.maxFiles > 0
                ? item.maxFiles
                : undefined
        return [
            {
                id: item.id,
                template: templateOf(item.template),
                question: item.question,
                answerKinds,
                ...(fields && { fields }),
                ...(maxFiles !== undefined && { maxFiles }),
            },
        ]
    })
    return {
        ...summary,
        version: body.version,
        items,
        submission: submissionOf(body.submission),
        ...(body.residence !== undefined && { residence: body.residence }),
    }
}

const requestPath = (id: string) => `/users/information-requests/${encodeURIComponent(id)}`

const READ_ROUTE = 'GET /users/information-requests/:id'
const REQUEST_DECODER = customDecoder(READ_ROUTE, (body) => {
    const parsed = narrow<RequestBody>(body, REQUEST)
    return parsed.ok ? requestOf(parsed.value) : null
})

/**
 * `GET /users/information-requests/:id`; null when the API has no open request by that id for the user
 * (404: closed, answered long ago, or never served). Throws on a failed read or a body this build cannot read.
 */
export async function fetchInformationRequest(id: string): Promise<InformationRequest | null> {
    const response = await apiFetch(requestPath(id), { method: 'GET', headers: kycClientHeaders() })
    if (response.status === 404) return null
    return decodeApiResponseOrThrow(response, REQUEST_DECODER, {
        route: READ_ROUTE,
        fallbackMessage: 'Could not read the information request',
    })
}

const SEND_ROUTE = 'POST /users/information-requests/:id/answers'
/** A 2xx body says accepted or unconfirmed, and both read as sent; any other body leaves the outcome unknown. */
const SEND_DECODER = customDecoder(SEND_ROUTE, (body) =>
    isRecord(body) && (body.status === 'accepted' || body.status === 'unconfirmed') ? body.status : null
)

/** The send waits for the provider's answer: longer than the client's usual 10 seconds. */
const SEND_TIMEOUT_MS = 90_000

const ANSWER_PROBLEMS: readonly AnswerProblem[] = [
    'missing_item',
    'unknown_item',
    'missing_text',
    'text_too_long',
    'missing_document',
    'too_many_files',
    'file_type',
    'file_too_large',
    'files_too_large',
    'image_too_small',
    'missing_fields',
    'invalid_field',
]

/** A refusal's body read into an outcome; the status decides where the body says nothing this build knows. */
function refusalOf(status: number, data: unknown): SendOutcome {
    const code = isRecord(data) && typeof data.code === 'string' ? data.code : undefined
    if (status === 400 || code === 'invalid_answer') {
        const problem = isRecord(data) ? ANSWER_PROBLEMS.find((known) => known === data.problem) : undefined
        const itemId = isRecord(data) && typeof data.itemId === 'string' ? data.itemId : undefined
        const rawFieldErrors = isRecord(data) && isRecord(data.fieldErrors) ? data.fieldErrors : undefined
        const fieldErrors = rawFieldErrors
            ? Object.fromEntries(
                  Object.entries(rawFieldErrors).filter(
                      (entry): entry is [string, string] => typeof entry[1] === 'string'
                  )
              )
            : undefined
        return {
            kind: 'invalid',
            problem: problem ?? 'invalid_answer',
            ...(itemId && { itemId }),
            ...(fieldErrors && Object.keys(fieldErrors).length > 0 && { fieldErrors }),
        }
    }
    if (status === 404 || status === 409) return { kind: 'changed' }
    if (status === 422) return { kind: 'refused' }
    // Only the API's own typed 502/503 refusals prove Bridge did not receive the answers.
    // Gateway 502/504 timeouts and untyped 5xx errors may arrive after forwarding, so treat them
    // as unknown and let the UI reconcile submission status before resending.
    if (status === 502 && code === 'provider_unavailable') return { kind: 'failed' }
    if (status === 503 && code === 'unavailable') return { kind: 'failed' }
    if (status >= 500) return { kind: 'unknown' }
    return { kind: 'failed' }
}

/**
 * `POST /users/information-requests/:id/answers`: every served item in one multipart request, so the
 * provider receives them in one call. The text goes as typed. Multipart cannot cross the native HTTP
 * bridge (`native-http.ts`), so this request takes the WebView's fetch on every platform.
 *
 * Parts: `version` (the item set the user answered), `text.<itemId>`, `file.<itemId>` (one part per file),
 * and `field.<itemId>.<fieldKey>`.
 */
export async function sendInformationRequestAnswers(
    request: Pick<InformationRequest, 'id' | 'version'>,
    answers: Readonly<Record<string, ItemAnswer>>
): Promise<SendOutcome> {
    const body = new FormData()
    body.append('version', request.version)
    for (const [itemId, answer] of Object.entries(answers)) {
        if (answer.text) body.append(`text.${itemId}`, answer.text)
        for (const file of answer.files ?? []) body.append(`file.${itemId}`, file, file.name)
        for (const [fieldKey, value] of Object.entries(answer.fields ?? {})) {
            if (value) body.append(`field.${itemId}.${fieldKey}`, value)
        }
    }
    let response: Response
    try {
        response = await apiFetch(`${requestPath(request.id)}/answers`, {
            method: 'POST',
            body,
            headers: kycClientHeaders(),
            timeoutMs: SEND_TIMEOUT_MS,
        })
    } catch {
        // a timeout or a lost connection: the answers may have arrived
        return { kind: 'unknown' }
    }
    const result = await decodeApiResponse(response, SEND_DECODER, {
        route: SEND_ROUTE,
        method: 'POST',
        fallbackMessage: 'Could not send the answers',
    })
    // 200 accepted, 202 taken and not confirmed yet: either way the request is in review
    if (result.ok) return { kind: 'sent' }
    // a 2xx the app cannot read: the answers may have arrived
    if (result.kind !== 'http') return { kind: 'unknown' }
    return refusalOf(result.status, result.body)
}
