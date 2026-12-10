import type { PaperworkVerificationField } from '@/app/actions/types/kyc-paperwork-verification.types'

/**
 * A provider's request for more information about the user's own account (a Bridge RFI, mono
 * projects/bridge-rfis.md, sections 3.4 and 3.5, and the phase 3 API plan). The API serves only requests
 * whose words a person approved, in the user's app language. These types are the app's side of the
 * contract; `information-requests.ts` is the one module that reads and sends them.
 */

/**
 * Where the request stands for the user. No other value exists: an older app ignores the field, and a
 * value a newer API adds is dropped by the reader, so the account keeps its own word.
 */
export const INFORMATION_REQUEST_STATES = ['preparing', 'open', 'in_review'] as const
export type InformationRequestState = (typeof INFORMATION_REQUEST_STATES)[number]

/** What the provider does at the deadline: it pauses the account (Bridge's `pause_customer`), or the request closes. */
export type OnExpiry = 'pause_account' | 'close_request'

/** One entry of `capabilities.informationRequests` on `GET /users/me`. Absent on an older API. */
export interface InformationRequestSummary {
    id: string
    /** the provider that asks; it holds that provider's accounts */
    provider: 'bridge'
    /** `preparing`: received, the words wait for approval; `open`: the user can answer; `in_review`: answered */
    state: InformationRequestState
    /** the provider's deadline (ISO 8601), or null for an undated due-now customer-record ask */
    deadline: string | null
    onExpiry: OnExpiry
    itemCount: number
    /** when the request opened (ISO 8601): it places the accounts' Activity rows. An API before it sends none */
    since?: string
}

/** The answers an item asks for: text, documents, structured paperwork fields, or a combination. Every listed kind is required. */
export type AnswerKind = 'text' | 'document' | 'fields'

/**
 * The subject an item is about. It selects our own translated heading; a subject this build does not
 * know reads as `other`.
 */
export const INFORMATION_REQUEST_TEMPLATES = [
    'source_of_funds',
    'occupation',
    'account_purpose',
    'expected_activity',
    'proof_of_address',
    'identity_document',
    'payment_purpose',
    'sender_relationship',
    'tax_id',
    'birth_details',
    'nationality',
    'other',
] as const
export type InformationRequestTemplate = (typeof INFORMATION_REQUEST_TEMPLATES)[number]

/** One item of `GET /users/information-requests/:id`: only items the provider still asks for are served. */
export interface InformationRequestItem {
    id: string
    template: InformationRequestTemplate
    /** the approved question, in the user's app language */
    question: string
    answerKinds: AnswerKind[]
    /** structured paperwork fields when `answerKinds` includes `'fields'` */
    fields?: PaperworkVerificationField[]
    /** per-item file cap when the API sets one; defaults to ANSWER_FILES_PER_ITEM */
    maxFiles?: number
}

/** The last send of the answers, as the API recorded it. */
export interface InformationRequestSubmission {
    status: 'sending' | 'unconfirmed' | 'accepted' | 'rejected'
    reason?: 'refused' | 'provider_error' | 'not_received'
    at: string
}

export interface InformationRequest extends InformationRequestSummary {
    /** the item set's hash, sent back with the answers */
    version: string
    /** empty unless the request is open */
    items: InformationRequestItem[]
    submission: InformationRequestSubmission | null
    /** ISO-2 residence country, used to configure country-specific structured fields */
    residence?: string | null
}

/** What the user gives for one item: the text as typed, the files, and structured field answers, as its kinds ask. */
export interface ItemAnswer {
    text?: string
    files?: File[]
    fields?: Record<string, string>
}

/** The API's limits on the answers (mono projects/bridge-rfis.md 9.1). */
export const ANSWER_TEXT_MAX = 3000
export const ANSWER_FILES_PER_ITEM = 3
export const ANSWER_FILE_MAX_BYTES = 10 * 1024 * 1024
export const ANSWER_ITEM_MAX_BYTES = 30 * 1024 * 1024
export const ANSWER_REQUEST_MAX_BYTES = 40 * 1024 * 1024
export const ANSWER_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic'] as const
/** The provider reads no image under 200×200 px (Bridge's RFI documents). */
export const ANSWER_IMAGE_MIN_PX = 200

/** Why the API refused one answer (`400 invalid_answer`). */
export type AnswerProblem =
    | 'missing_item'
    | 'unknown_item'
    | 'missing_text'
    | 'text_too_long'
    | 'missing_document'
    | 'too_many_files'
    | 'file_type'
    | 'file_too_large'
    | 'files_too_large'
    | 'image_too_small'
    | 'missing_fields'
    | 'invalid_field'

/**
 * The outcome of `POST /users/information-requests/:id/answers`.
 * - `sent`: accepted, or taken and not confirmed yet (202): either way the request is in review.
 * - `invalid`: one answer cannot go; `itemId` names its item when the API names one.
 * - `changed`: the request is no longer the one on screen (not open, items changed, a send in progress): read it again.
 * - `refused`: the provider refused the answers.
 * - `failed`: nothing reached the provider (it or the API was unavailable): the user can send again.
 * - `unknown`: a timeout or a lost connection; the answers may have arrived, so the app reads the request
 *   again before it asks the user to send again.
 */
export type SendOutcome =
    | { kind: 'sent' }
    | {
          kind: 'invalid'
          problem: AnswerProblem | 'invalid_answer'
          itemId?: string
          fieldErrors?: Record<string, string>
      }
    | { kind: 'changed' }
    | { kind: 'refused' }
    | { kind: 'failed' }
    | { kind: 'unknown' }
