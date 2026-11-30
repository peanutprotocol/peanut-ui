/**
 * The one merge Home and the Activity page share (TASK-25133 smoke, Aleks 30 Nov 2026): a verification
 * row sits at its own time among the payments and stays in Activity for good, as the ID check's row
 * does. The page loads history in pages; a row shows once, at its place, and never jumps.
 */
import type { ActivityStatusRow } from '@/features/home/homeVerification'
import { mergeVerificationRows } from '../verificationActivityEntry'

const payment = (uuid: string, timestamp: string) => ({ uuid, timestamp })

const BRL_IN_REVIEW: ActivityStatusRow = {
    kind: 'account',
    account: { currency: 'BRL', transfer: true },
    word: 'under_review',
    since: '2026-11-20T10:00:00.000Z',
}
const CARD_REFUSED: ActivityStatusRow = { kind: 'card', word: 'not_approved' }

// page 1 reaches back to 28 Nov; page 2 holds the rest
const PAGE_1 = [payment('p-30', '2026-11-30T12:00:00.000Z'), payment('p-28', '2026-11-28T12:00:00.000Z')]
const PAGE_2 = [payment('p-25', '2026-11-25T12:00:00.000Z'), payment('p-15', '2026-11-15T12:00:00.000Z')]
const PAGE_1_THROUGH = Date.parse('2026-11-28T12:00:00.000Z')
const PAGE_2_THROUGH = Date.parse('2026-11-15T12:00:00.000Z')

const uuids = (list: Array<{ uuid: string }>) => list.map((entry) => entry.uuid)

describe('mergeVerificationRows', () => {
    it('places a row between the two payments around its time', () => {
        const row = { ...BRL_IN_REVIEW, since: '2026-11-29T12:00:00.000Z' }
        expect(uuids(mergeVerificationRows(PAGE_1, [row]))).toEqual(['p-30', 'verification-BRL', 'p-28'])
    })

    it('holds a row older than the first page until the page around it loads, then shows it once', () => {
        const page1 = mergeVerificationRows(PAGE_1, [BRL_IN_REVIEW], { loadedThroughMs: PAGE_1_THROUGH })
        expect(uuids(page1)).toEqual(['p-30', 'p-28'])

        const page2 = mergeVerificationRows([...PAGE_1, ...PAGE_2], [BRL_IN_REVIEW], {
            loadedThroughMs: PAGE_2_THROUGH,
        })
        expect(uuids(page2)).toEqual(['p-30', 'p-28', 'p-25', 'verification-BRL', 'p-15'])
    })

    it('keeps a row of the first page in its place when the second page loads, with no duplicate', () => {
        const row = { ...BRL_IN_REVIEW, since: '2026-11-29T12:00:00.000Z' }
        const page1 = mergeVerificationRows(PAGE_1, [row], { loadedThroughMs: PAGE_1_THROUGH })
        const page2 = mergeVerificationRows([...PAGE_1, ...PAGE_2], [row], { loadedThroughMs: PAGE_2_THROUGH })

        expect(uuids(page1)).toEqual(['p-30', 'verification-BRL', 'p-28'])
        expect(uuids(page2)).toEqual(['p-30', 'verification-BRL', 'p-28', 'p-25', 'p-15'])
    })

    it('places a row without a time below every dated entry, after the last page', () => {
        const page1 = mergeVerificationRows(PAGE_1, [CARD_REFUSED], { loadedThroughMs: PAGE_1_THROUGH })
        expect(uuids(page1)).toEqual(['p-30', 'p-28'])

        const lastPage = mergeVerificationRows([...PAGE_1, ...PAGE_2], [CARD_REFUSED], { loadedThroughMs: null })
        expect(uuids(lastPage)).toEqual(['p-30', 'p-28', 'p-25', 'p-15', 'verification-card'])
    })

    it('gives Home the newest rows only; the full list keeps a row that newer ones passed', () => {
        const all = [...PAGE_1, ...PAGE_2, payment('p-29', '2026-11-29T12:00:00.000Z')]

        expect(uuids(mergeVerificationRows(all, [BRL_IN_REVIEW], { limit: 4 }))).toEqual([
            'p-30',
            'p-29',
            'p-28',
            'p-25',
        ])
        expect(uuids(mergeVerificationRows(all, [BRL_IN_REVIEW]))).toContain('verification-BRL')
    })
})
