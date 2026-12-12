/**
 * The typed answers of one request, kept for this browser session only, as the ID check's answers are
 * (`paperwork-verification/answerDraft.ts`): never in the URL, which reaches analytics and logs. Scoped
 * per account and request; it goes once the answers are sent, at the end of the session, or after a
 * week. Files and tax numbers are never kept in storage: a reload asks for them again.
 */
const PREFIX = 'peanut:informationRequestDraft:'
const FIELDS_PREFIX = 'peanut:informationRequestFieldsDraft:'
const TTL_MS = 7 * 24 * 60 * 60 * 1000
// Tax numbers never touch storage, matching paperwork-verification/answerDraft.ts.
const NEVER_KEPT_FIELD_KEYS = new Set(['taxId', 'foreignTaxId'])

/** The text typed for each item, by item id. */
export type AnswerTexts = Record<string, string>

/** The structured field values for each item, by item id then field key. */
export type AnswerFields = Record<string, Record<string, string>>

type Draft = { version?: string; texts: AnswerTexts; updatedAt: number }
type FieldsDraft = { version?: string; fields: AnswerFields; updatedAt: number }

const keyFor = (userId: string, requestId: string) => `${PREFIX}${userId}:${requestId}`
const fieldsKeyFor = (userId: string, requestId: string) => `${FIELDS_PREFIX}${userId}:${requestId}`

function parseTextDraft(raw: string | null, version?: string): Draft | null {
    if (!raw) return null
    try {
        const draft = JSON.parse(raw) as Draft
        if (!draft?.texts || typeof draft.updatedAt !== 'number' || Date.now() - draft.updatedAt > TTL_MS) return null
        if (version !== undefined && draft.version !== version) return null
        return draft
    } catch {
        return null
    }
}

function parseFieldsDraft(raw: string | null, version?: string): FieldsDraft | null {
    if (!raw) return null
    try {
        const draft = JSON.parse(raw) as FieldsDraft
        if (!draft?.fields || typeof draft.updatedAt !== 'number' || Date.now() - draft.updatedAt > TTL_MS) return null
        if (version !== undefined && draft.version !== version) return null
        return draft
    } catch {
        return null
    }
}

export function readAnswerTexts(userId: string | undefined, requestId: string | null, version?: string): AnswerTexts {
    if (!userId || !requestId) return {}
    try {
        const storageKey = keyFor(userId, requestId)
        const raw = window.sessionStorage.getItem(storageKey)
        if (!raw) return {}
        const draft = parseTextDraft(raw, version)
        if (!draft) {
            window.sessionStorage.removeItem(storageKey)
            return {}
        }
        return draft.texts
    } catch {
        return {}
    }
}

export function keepAnswerTexts(
    userId: string | undefined,
    requestId: string | null,
    texts: AnswerTexts,
    version?: string
) {
    if (!userId || !requestId) return
    try {
        const kept = Object.fromEntries(Object.entries(texts).filter(([, text]) => text.length > 0))
        if (Object.keys(kept).length)
            window.sessionStorage.setItem(
                keyFor(userId, requestId),
                JSON.stringify({
                    ...(version !== undefined && { version }),
                    texts: kept,
                    updatedAt: Date.now(),
                } satisfies Draft)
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

export function readAnswerFields(userId: string | undefined, requestId: string | null, version?: string): AnswerFields {
    if (!userId || !requestId) return {}
    try {
        const storageKey = fieldsKeyFor(userId, requestId)
        const raw = window.sessionStorage.getItem(storageKey)
        if (!raw) return {}
        const draft = parseFieldsDraft(raw, version)
        if (!draft) {
            window.sessionStorage.removeItem(storageKey)
            return {}
        }
        return draft.fields
    } catch {
        return {}
    }
}

export function keepAnswerFields(
    userId: string | undefined,
    requestId: string | null,
    fields: AnswerFields,
    version?: string
) {
    if (!userId || !requestId) return
    try {
        const kept = Object.fromEntries(
            Object.entries(fields)
                .map(([itemId, values]) => [
                    itemId,
                    Object.fromEntries(
                        Object.entries(values).filter(
                            ([key, value]) => !NEVER_KEPT_FIELD_KEYS.has(key) && value !== undefined
                        )
                    ),
                ])
                .filter(([, values]) => Object.keys(values).length > 0)
        )
        if (Object.keys(kept).length)
            window.sessionStorage.setItem(
                fieldsKeyFor(userId, requestId),
                JSON.stringify({
                    ...(version !== undefined && { version }),
                    fields: kept,
                    updatedAt: Date.now(),
                } satisfies FieldsDraft)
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

/** Removes all information-request drafts (or those for one account) on sign-out. */
export function forgetAllInformationRequestDrafts(userId?: string | null) {
    const textPrefix = userId ? `${PREFIX}${userId}:` : PREFIX
    const fieldsPrefix = userId ? `${FIELDS_PREFIX}${userId}:` : FIELDS_PREFIX
    try {
        const keys: string[] = []
        for (let index = 0; index < window.sessionStorage.length; index++) {
            const key = window.sessionStorage.key(index)
            if (key && (key.startsWith(textPrefix) || key.startsWith(fieldsPrefix))) keys.push(key)
        }
        for (const key of keys) window.sessionStorage.removeItem(key)
    } catch {}
}

/** Removes expired information-request drafts left behind by previous sessions. */
export function sweepExpiredInformationRequestDrafts() {
    try {
        const keys: string[] = []
        for (let index = 0; index < window.sessionStorage.length; index++) {
            const key = window.sessionStorage.key(index)
            if (key && (key.startsWith(PREFIX) || key.startsWith(FIELDS_PREFIX))) keys.push(key)
        }
        for (const key of keys) {
            const raw = window.sessionStorage.getItem(key)
            const valid = key.startsWith(PREFIX) ? parseTextDraft(raw) : parseFieldsDraft(raw)
            if (!valid) window.sessionStorage.removeItem(key)
        }
    } catch {}
}
