/** @jest-environment jsdom */
import {
    forgetAllMantecaLimitIncreaseDrafts,
    forgetLimitIncreaseCommentDraft,
    isHeicFile,
    keepLimitIncreaseCommentDraft,
    mergePickedLimitFiles,
    prepareLimitIncreaseFiles,
    readLimitIncreaseCommentDraft,
} from '../mantecaLimitIncreaseDraft'
import { MANTECA_LIMIT_MAX_FILES } from '@/services/manteca-limit-increase'

beforeEach(() => {
    window.sessionStorage.clear()
})

describe('mantecaLimitIncreaseDraft', () => {
    it('persists, scopes per user+geo, and wipes all drafts on logout', () => {
        keepLimitIncreaseCommentDraft('user-a', 'AR', 'Monthly salary')
        keepLimitIncreaseCommentDraft('user-b', 'BR', 'IRPF return')

        expect(readLimitIncreaseCommentDraft('user-a', 'AR')).toBe('Monthly salary')
        expect(readLimitIncreaseCommentDraft('user-a', 'BR')).toBe('')
        expect(readLimitIncreaseCommentDraft('user-b', 'BR')).toBe('IRPF return')

        forgetLimitIncreaseCommentDraft('user-a', 'AR')
        expect(readLimitIncreaseCommentDraft('user-a', 'AR')).toBe('')
        expect(readLimitIncreaseCommentDraft('user-b', 'BR')).toBe('IRPF return')

        forgetAllMantecaLimitIncreaseDrafts()
        expect(readLimitIncreaseCommentDraft('user-b', 'BR')).toBe('')
    })

    it('returns too_many error when selection exceeds 8 files instead of silently dropping (R2-F28)', () => {
        const existing = Array.from(
            { length: MANTECA_LIMIT_MAX_FILES },
            (_, i) => new File(['%PDF-1.4'], `doc-${i + 1}.pdf`, { type: 'application/pdf' })
        )
        const extra = new File(['%PDF-1.4'], 'doc-9.pdf', { type: 'application/pdf' })

        const res = mergePickedLimitFiles(existing, [extra])
        expect(res.files).toHaveLength(MANTECA_LIMIT_MAX_FILES)
        expect(res.error).toBe('too_many')
    })

    it('passes a single HEIC file through untouched, and fails fast on multi-file HEIC when browser cannot decode (R2-F1)', async () => {
        const heic1 = new File(['heic-bytes'], 'photo-1.heic', { type: 'image/heic' })
        const heic2 = new File(['heic-bytes'], 'photo-2.heic', { type: 'image/heic' })
        const pdf = new File(['%PDF-1.4'], 'payslip.pdf', { type: 'application/pdf' })

        expect(isHeicFile(heic1)).toBe(true)
        expect(isHeicFile(pdf)).toBe(false)

        // Single HEIC passes through raw without needing client decoding
        const single = await prepareLimitIncreaseFiles([heic1])
        expect(single).toEqual({ ok: true, files: [heic1] })

        // Multiple files containing HEIC in jsdom (no createImageBitmap) returns heic_multi_unsupported
        const multi = await prepareLimitIncreaseFiles([heic1, heic2])
        expect(multi).toEqual({ ok: false, error: 'heic_multi_unsupported' })
    })
})
