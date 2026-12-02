import {
    ANSWER_FILE_MAX_BYTES,
    ANSWER_FILE_TYPES,
    ANSWER_FILES_PER_ITEM,
    ANSWER_IMAGE_MIN_PX,
    ANSWER_REQUEST_MAX_BYTES,
    type InformationRequest,
    type InformationRequestItem,
    type ItemAnswer,
    type SendOutcome,
} from '@/services/information-requests.types'
import type { AnswerTexts } from './answerTextDraft'

/**
 * The request flow's decisions, as pure functions: which step the URL names, whether an item has its
 * answers, whether a file may go, and what the one send carries.
 */

/** One item per step, then the send step, then the result. */
export type FlowStep = { kind: 'item'; index: number } | { kind: 'send' } | { kind: 'sent' }

const SEND = 'send'
const SENT = 'sent'

/** The step the URL's `step` names; anything this request does not have opens its first item. */
export function flowStep(param: string | null, itemCount: number): FlowStep {
    if (param === SENT) return { kind: 'sent' }
    if (param === SEND && itemCount > 0) return { kind: 'send' }
    const index = Number(param) - 1
    return { kind: 'item', index: Number.isInteger(index) && index >= 0 && index < itemCount ? index : 0 }
}

/** The URL's `step` for a step: the item's number from 1, `send` or `sent`. */
export function stepParam(step: FlowStep): string {
    return step.kind === 'item' ? String(step.index + 1) : step.kind === 'send' ? SEND : SENT
}

/** An item has its answers when it has every kind it asks for: the text, the files, or both. */
export function itemAnswered(item: InformationRequestItem, text: string | undefined, files: readonly File[]): boolean {
    return (
        (!item.answerKinds.includes('text') || !!text?.trim()) &&
        (!item.answerKinds.includes('document') || files.length > 0)
    )
}

/** Extensions for a file the browser gives no type (HEIC on some phones). */
const EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'heic']

/**
 * Why an item's files cannot go. The app finds a wrong type, a file over 10 MB and a JPG or PNG under
 * 200×200 px when the file is picked; the API names files over the item's limit together and a HEIC photo
 * that is too small, which the app cannot measure.
 */
export type FileProblem = 'too_large' | 'wrong_type' | 'files_too_large' | 'image_too_small'

/** Why a picked file cannot go: the provider takes pdf, jpeg, png or heic, up to 10 MB each. */
export function fileProblem(file: Pick<File, 'name' | 'size' | 'type'>): 'too_large' | 'wrong_type' | null {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    const typed = file.type
        ? (ANSWER_FILE_TYPES as readonly string[]).includes(file.type)
        : EXTENSIONS.includes(extension)
    if (!typed) return 'wrong_type'
    return file.size > ANSWER_FILE_MAX_BYTES ? 'too_large' : null
}

/** A JPG or PNG: the browser can read its size, so the app refuses one too small when it is picked. */
export function measurable(file: Pick<File, 'name' | 'type'>): boolean {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    return file.type
        ? file.type === 'image/jpeg' || file.type === 'image/png'
        : ['jpg', 'jpeg', 'png'].includes(extension)
}

/** An image the provider cannot read: under 200×200 px. An unknown size is the API's to decide. */
export function imageTooSmall(size: { width: number; height: number } | null): boolean {
    return !!size && (size.width < ANSWER_IMAGE_MIN_PX || size.height < ANSWER_IMAGE_MIN_PX)
}

/** How many more files an item takes. */
export const filesLeft = (files: readonly File[]) => Math.max(0, ANSWER_FILES_PER_ITEM - files.length)

/** What the send carries for each item: the text as typed, and the files, only of the kinds it asks for. */
export function answersToSend(
    items: readonly InformationRequestItem[],
    texts: AnswerTexts,
    files: Readonly<Record<string, readonly File[]>>
): Record<string, ItemAnswer> {
    return Object.fromEntries(
        items.map((item) => {
            const text = item.answerKinds.includes('text') ? texts[item.id] : undefined
            const itemFiles = item.answerKinds.includes('document') ? (files[item.id] ?? []) : []
            return [
                item.id,
                {
                    ...(text?.trim() && { text }),
                    ...(itemFiles.length > 0 && { files: [...itemFiles] }),
                },
            ]
        })
    )
}

/** The files of every item together are over the request's limit (40 MB): the API would refuse the send. */
export function filesOverRequestLimit(files: Readonly<Record<string, readonly File[]>>): boolean {
    return (
        Object.values(files).reduce((sum, list) => sum + list.reduce((total, file) => total + file.size, 0), 0) >
        ANSWER_REQUEST_MAX_BYTES
    )
}

/**
 * Where the send stands. The one owner of this state is `useInformationRequestFlow`; the transitions are the
 * two functions below.
 * - `checking`: the outcome is unknown (a timeout, a lost connection, a body the app cannot read), or the
 *   request changed under the user; the app reads the request again before it offers another send.
 * - `check_failed`: that read failed too: still unknown, so the user can check again, never send again.
 * - `failed`: the app knows nothing reached the provider; the user can send again.
 * - `refused`: the provider refused the answers; only support can help.
 */
export type SendStatus =
    | { kind: 'ready' }
    | { kind: 'checking'; after: 'unknown' | 'changed' }
    | { kind: 'check_failed'; after: 'unknown' | 'changed' }
    | { kind: 'failed' }
    | { kind: 'refused' }
    | { kind: 'sent' }

/** An answer the API refused for one item, shown under that item's picker. */
const ITEM_PROBLEMS: Readonly<Partial<Record<string, FileProblem>>> = {
    file_type: 'wrong_type',
    file_too_large: 'too_large',
    files_too_large: 'files_too_large',
    image_too_small: 'image_too_small',
}

/** The send's outcome as the next status, and the item to show again when one answer cannot go. */
export function afterSend(outcome: SendOutcome): {
    status: SendStatus
    itemProblem?: { itemId: string; problem: FileProblem }
} {
    switch (outcome.kind) {
        case 'sent':
            return { status: { kind: 'sent' } }
        case 'refused':
            return { status: { kind: 'refused' } }
        case 'failed':
            return { status: { kind: 'failed' } }
        case 'unknown':
            return { status: { kind: 'checking', after: 'unknown' } }
        case 'changed':
            return { status: { kind: 'checking', after: 'changed' } }
        case 'invalid': {
            const problem = ITEM_PROBLEMS[outcome.problem]
            // the app checks the other answers before it sends, so another refusal means its copy is out of date
            if (!problem || !outcome.itemId) return { status: { kind: 'checking', after: 'changed' } }
            return { status: { kind: 'ready' }, itemProblem: { itemId: outcome.itemId, problem } }
        }
    }
}

/** The provider has the answers, or the API is still sending them: the request is in review for the user. */
export function answersTaken(request: Pick<InformationRequest, 'state' | 'submission'>): boolean {
    const submission = request.submission?.status
    return (
        request.state === 'in_review' ||
        submission === 'accepted' ||
        submission === 'unconfirmed' ||
        submission === 'sending'
    )
}

/** The provider's system refused the last send before any review: nothing arrived, and only support can finish it. */
export function refusedByProvider(request: Pick<InformationRequest, 'submission'>): boolean {
    return request.submission?.status === 'rejected' && request.submission.reason === 'refused'
}

/**
 * The status once the request was read again after an unknown outcome or a change. `null` is a request the
 * API no longer serves (closed). The user may send again only when the app knows that nothing arrived.
 */
export function afterCheck(
    after: 'unknown' | 'changed',
    request: InformationRequest | null | 'read_failed'
): SendStatus {
    if (request === 'read_failed') return { kind: 'check_failed', after }
    if (request && answersTaken(request)) return { kind: 'sent' }
    // closed (null) or back to preparing: the flow shows the request as it now stands
    if (request === null || request.state !== 'open') return { kind: 'ready' }
    if (refusedByProvider(request)) return { kind: 'refused' }
    return after === 'unknown' ? { kind: 'failed' } : { kind: 'ready' }
}
