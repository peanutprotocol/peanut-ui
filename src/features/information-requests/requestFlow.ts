import {
    ANSWER_FILE_MAX_BYTES,
    ANSWER_FILE_TYPES,
    ANSWER_FILES_PER_ITEM,
    type InformationRequestItem,
    type ItemAnswer,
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
const EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'heic', 'heif']

/** Why a picked file cannot go: the provider takes pdf, jpeg, png or heic, up to 10 MB each. */
export function fileProblem(file: Pick<File, 'name' | 'size' | 'type'>): 'too_large' | 'wrong_type' | null {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    const typed = file.type
        ? (ANSWER_FILE_TYPES as readonly string[]).includes(file.type) || file.type === 'image/heif'
        : EXTENSIONS.includes(extension)
    if (!typed) return 'wrong_type'
    return file.size > ANSWER_FILE_MAX_BYTES ? 'too_large' : null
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
