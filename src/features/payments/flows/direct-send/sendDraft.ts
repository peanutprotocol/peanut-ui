import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'

/**
 * The amount and note typed for one recipient and not sent yet. Back from Send (even with the Add sheet
 * open, blind QA on Release 171) and a later return to the same person bring both back.
 *
 * Session storage keyed by the user and the recipient, never the URL: the note is free text and may hold
 * personal data (design.md § state). The amount also rides in the URL while the page is open.
 */
export interface SendDraft {
    amount: string
    message: string
}

/** Signed-in accounts only: a guest has no draft, so no draft can pass between a guest and an account. */
const sendDraftKey = (userId: string, username: string) => `peanut:send-draft:${userId}:${username.toLowerCase()}`

export function readSendDraft(userId: string, username: string): SendDraft | null {
    try {
        const raw = readStoredValue(sendDraftKey(userId, username), 'sessionStorage')
        if (!raw) return null
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null) return null
        const { amount, message } = parsed as Record<string, unknown>
        return {
            amount: typeof amount === 'string' ? amount : '',
            message: typeof message === 'string' ? message : '',
        }
    } catch {
        return null
    }
}

/** An empty draft is no draft: it is removed, so a sent or cleared form opens empty next time. */
export function writeSendDraft(userId: string, username: string, draft: SendDraft): void {
    const key = sendDraftKey(userId, username)
    if (!draft.amount && !draft.message) {
        removeStoredValue(key, 'sessionStorage')
        return
    }
    writeStoredValue(key, JSON.stringify(draft), 'sessionStorage')
}
