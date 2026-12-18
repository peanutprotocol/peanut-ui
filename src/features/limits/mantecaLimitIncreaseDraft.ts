import { fileProblem, type FileProblem } from '@/features/information-requests/requestFlow'
import {
    MANTECA_LIMIT_COMMENT_MAX,
    MANTECA_LIMIT_MAX_FILE_BYTES,
    MANTECA_LIMIT_MAX_FILES,
    MANTECA_LIMIT_MAX_TOTAL_BYTES,
    type MantecaLimitIncreaseGeo,
} from '@/services/manteca-limit-increase'

/**
 * Optional note draft for a Manteca limit-increase request, kept in sessionStorage only
 * (never in the URL, which reaches analytics and logs). Scoped per user and geo.
 */
const DRAFT_PREFIX = 'peanut:mantecaLimitIncreaseComment:'
const TTL_MS = 7 * 24 * 60 * 60 * 1000

type CommentDraft = { comment: string; updatedAt: number }

const keyFor = (userId: string, geo: MantecaLimitIncreaseGeo) => `${DRAFT_PREFIX}${userId}:${geo}`

export function readLimitIncreaseCommentDraft(userId: string | undefined, geo: MantecaLimitIncreaseGeo | null): string {
    if (!userId || !geo) return ''
    try {
        const storageKey = keyFor(userId, geo)
        const raw = window.sessionStorage.getItem(storageKey)
        if (!raw) return ''
        const parsed = JSON.parse(raw) as CommentDraft
        if (typeof parsed?.comment !== 'string' || typeof parsed.updatedAt !== 'number') {
            window.sessionStorage.removeItem(storageKey)
            return ''
        }
        if (Date.now() - parsed.updatedAt > TTL_MS) {
            window.sessionStorage.removeItem(storageKey)
            return ''
        }
        return parsed.comment.slice(0, MANTECA_LIMIT_COMMENT_MAX)
    } catch {
        return ''
    }
}

export function keepLimitIncreaseCommentDraft(
    userId: string | undefined,
    geo: MantecaLimitIncreaseGeo | null,
    comment: string
): void {
    if (!userId || !geo) return
    try {
        const storageKey = keyFor(userId, geo)
        const clipped = comment.slice(0, MANTECA_LIMIT_COMMENT_MAX)
        if (clipped.length > 0) {
            window.sessionStorage.setItem(
                storageKey,
                JSON.stringify({ comment: clipped, updatedAt: Date.now() } satisfies CommentDraft)
            )
        } else {
            window.sessionStorage.removeItem(storageKey)
        }
    } catch {
        // storage unavailable (private mode, quota): keep draft in memory only
    }
}

export function forgetLimitIncreaseCommentDraft(userId: string | undefined, geo: MantecaLimitIncreaseGeo | null): void {
    if (!userId || !geo) return
    try {
        window.sessionStorage.removeItem(keyFor(userId, geo))
    } catch {}
}

export function forgetAllMantecaLimitIncreaseDrafts(): void {
    try {
        const keys: string[] = []
        for (let i = 0; i < window.sessionStorage.length; i += 1) {
            const key = window.sessionStorage.key(i)
            if (key?.startsWith(DRAFT_PREFIX)) keys.push(key)
        }
        for (const key of keys) window.sessionStorage.removeItem(key)
    } catch {}
}

/**
 * Validate and append newly picked files to an existing selection for a Manteca limit-increase upload.
 * Enforces type (PDF/JPG/PNG/HEIC), 10 MB per file, 25 MB total, and at most 8 files.
 */
export function mergePickedLimitFiles(
    existing: readonly File[],
    incoming: readonly File[]
): { files: File[]; error: FileProblem | null } {
    const next = [...existing]
    let totalBytes = next.reduce((sum, f) => sum + f.size, 0)
    let error: FileProblem | null = null

    for (const file of incoming) {
        if (next.length >= MANTECA_LIMIT_MAX_FILES) break
        const problem = fileProblem(file)
        if (problem) {
            error = problem
            continue
        }
        if (file.size > MANTECA_LIMIT_MAX_FILE_BYTES) {
            error = 'too_large'
            continue
        }
        if (totalBytes + file.size > MANTECA_LIMIT_MAX_TOTAL_BYTES) {
            error = 'files_too_large'
            continue
        }
        next.push(file)
        totalBytes += file.size
    }

    return { files: next, error }
}
