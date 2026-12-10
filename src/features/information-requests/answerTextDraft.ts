/**
 * The typed answers of one request, kept for this browser session only, as the ID check's answers are
 * (`paperwork-verification/answerDraft.ts`): never in the URL, which reaches analytics and logs. Scoped
 * per account and request; it goes once the answers are sent, at the end of the session, or after a
 * week. Files are not kept: a reload asks for them again.
 */
const PREFIX = 'peanut:informationRequestDraft:'
const FIELDS_PREFIX = 'peanut:informationRequestFieldsDraft:'
const TTL_MS = 7 * 24 * 60 * 60 * 1000

/** The text typed for each item, by item id. */
export type AnswerTexts = Record<string, string>

/** The structured field values for each item, by item id then field key. */
export type AnswerFields = Record<string, Record<string, string>>

type Draft = { texts: AnswerTexts; updatedAt: number }
type FieldsDraft = { fields: AnswerFields; updatedAt: number }

const keyFor = (userId: string, requestId: string) => `${PREFIX}${userId}:${requestId}`
const fieldsKeyFor = (userId: string, requestId: string) => `${FIELDS_PREFIX}${userId}:${requestId}`

export function readAnswerTexts(userId: string | undefined, requestId: string | null): AnswerTexts {
    if (!userId || !requestId) return {}
    try {
        const raw = window.sessionStorage.getItem(keyFor(userId, requestId))
        if (!raw) return {}
        const draft = JSON.parse(raw) as Draft
        if (!draft?.texts || typeof draft.updatedAt !== 'number' || Date.now() - draft.updatedAt > TTL_MS) {
            window.sessionStorage.removeItem(keyFor(userId, requestId))
            return {}
        }
        return draft.texts
    } catch {
        return {}
    }
}

export function keepAnswerTexts(userId: string | undefined, requestId: string | null, texts: AnswerTexts) {
    if (!userId || !requestId) return
    try {
        const kept = Object.fromEntries(Object.entries(texts).filter(([, text]) => text.length > 0))
        if (Object.keys(kept).length)
            window.sessionStorage.setItem(
                keyFor(userId, requestId),
                JSON.stringify({ texts: kept, updatedAt: Date.now() } satisfies Draft)
            )
        else window.sessionStorage.removeItem(keyFor(userId, requestId))
    } catch {
        // storage unavailable (private mode, full): the answers stay in memory only
    }
}

export function forgetAnswerTexts(userId: string | undefined, requestId: string | null) {
    if (!userId || !requestId) return
    try {
        window.sessionStorage.removeItem(keyFor(userId, requestId))
    } catch {}
}

export function readAnswerFields(userId: string | undefined, requestId: string | null): AnswerFields {
    if (!userId || !requestId) return {}
    try {
        const raw = window.sessionStorage.getItem(fieldsKeyFor(userId, requestId))
        if (!raw) return {}
        const draft = JSON.parse(raw) as FieldsDraft
        if (!draft?.fields || typeof draft.updatedAt !== 'number' || Date.now() - draft.updatedAt > TTL_MS) {
            window.sessionStorage.removeItem(fieldsKeyFor(userId, requestId))
            return {}
        }
        return draft.fields
    } catch {
        return {}
    }
}

export function keepAnswerFields(userId: string | undefined, requestId: string | null, fields: AnswerFields) {
    if (!userId || !requestId) return
    try {
        const kept = Object.fromEntries(
            Object.entries(fields)
                .map(([itemId, values]) => [
                    itemId,
                    Object.fromEntries(Object.entries(values).filter(([, value]) => value.length > 0)),
                ])
                .filter(([, values]) => Object.keys(values).length > 0)
        )
        if (Object.keys(kept).length)
            window.sessionStorage.setItem(
                fieldsKeyFor(userId, requestId),
                JSON.stringify({ fields: kept, updatedAt: Date.now() } satisfies FieldsDraft)
            )
        else window.sessionStorage.removeItem(fieldsKeyFor(userId, requestId))
    } catch {
        // storage unavailable (private mode, full): the answers stay in memory only
    }
}

export function forgetAnswerFields(userId: string | undefined, requestId: string | null) {
    if (!userId || !requestId) return
    try {
        window.sessionStorage.removeItem(fieldsKeyFor(userId, requestId))
    } catch {}
}
