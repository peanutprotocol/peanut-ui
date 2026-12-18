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

export type LimitFileProblem = FileProblem | 'too_many'

/**
 * Validate and append newly picked files to an existing selection for a Manteca limit-increase upload.
 * Enforces type (PDF/JPG/PNG/HEIC), 10 MB per file, 25 MB total, and at most 8 files.
 * Returns `too_many` rather than silently dropping files when the selection exceeds 8 files.
 */
export function mergePickedLimitFiles(
    existing: readonly File[],
    incoming: readonly File[]
): { files: File[]; error: LimitFileProblem | null } {
    const next = [...existing]
    let totalBytes = next.reduce((sum, f) => sum + f.size, 0)
    let error: LimitFileProblem | null = null

    for (const file of incoming) {
        if (next.length >= MANTECA_LIMIT_MAX_FILES) {
            error = 'too_many'
            break
        }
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

export function isHeicFile(file: Pick<File, 'name' | 'type'>): boolean {
    const mime = file.type.toLowerCase()
    if (mime === 'image/heic' || mime === 'image/heif') return true
    const lower = file.name.toLowerCase()
    return lower.endsWith('.heic') || lower.endsWith('.heif')
}

async function convertHeicFileToJpeg(file: File): Promise<File | null> {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
    let bitmap: ImageBitmap | null = null
    try {
        bitmap = await createImageBitmap(file)
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        ctx.drawImage(bitmap, 0, 0)
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
        if (!blob) return null
        const jpegName = file.name.replace(/\.(heic|heif)$/i, '') + '.jpg'
        return new File([blob], jpegName, { type: 'image/jpeg', lastModified: file.lastModified })
    } catch {
        return null
    } finally {
        bitmap?.close()
    }
}

/**
 * Multi-file uploads are merged into one PDF on the server using sharp/libvips, which has no HEVC
 * decoder in prebuilt Linux binaries (single-file HEIC passes through raw without decoding).
 * Convert HEIC files client-side to JPEG when combining multiple files; fail fast with a clear
 * user-facing error on browsers that cannot decode HEIC.
 */
export async function prepareLimitIncreaseFiles(
    files: readonly File[]
): Promise<{ ok: true; files: File[] } | { ok: false; error: 'heic_multi_unsupported' }> {
    if (files.length <= 1 || !files.some(isHeicFile)) {
        return { ok: true, files: [...files] }
    }
    const prepared: File[] = []
    for (const file of files) {
        if (!isHeicFile(file)) {
            prepared.push(file)
            continue
        }
        const converted = await convertHeicFileToJpeg(file)
        if (!converted) {
            return { ok: false, error: 'heic_multi_unsupported' }
        }
        prepared.push(converted)
    }
    return { ok: true, files: prepared }
}
