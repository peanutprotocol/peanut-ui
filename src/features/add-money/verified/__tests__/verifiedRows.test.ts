/** @jest-environment jsdom */
import type { AddMoneyRowStates } from '@/features/add-money/addMoneyMethods'
import {
    identityJustApproved,
    markIdentityApproved,
    returningFromRow,
    rowReturn,
    rowStates,
    rowsSettled,
    verifiedEventState,
    verifiedEventStates,
    verifiedPageAccess,
    verifiedPagePath,
} from '../verifiedRows'

describe('verifiedPagePath', () => {
    it('opens the page alone for a self-started check, with the task to go back to for one opened from a task', () => {
        expect(verifiedPagePath(null)).toBe('/verified')
        expect(verifiedPagePath('/card?step=funding')).toBe('/verified?returnTo=%2Fcard%3Fstep%3Dfunding')
    })
})

describe('rowStates', () => {
    const rows = (bank: AddMoneyRowStates['bank'], ars: AddMoneyRowStates['ars']['word']): AddMoneyRowStates => ({
        bank,
        ars: { word: ars, beforeIdCheck: false },
        pix: { word: null, beforeIdCheck: false },
    })
    it("reports each shown row's word, the bank row's kind when it has none, and leaves crypto out", () => {
        expect(
            rowStates(['ars', 'bank', 'crypto'], rows({ kind: 'status', word: 'under_review', usd: true }, 'available'))
        ).toEqual({ ars: 'available', bank: 'under_review' })
        expect(rowStates(['bank', 'pix', 'crypto'], rows({ kind: 'not-asked' }, null))).toEqual({
            bank: 'not-asked',
            pix: 'unknown',
        })
    })
    it('counts the rows as settled once none gets ready or waits for its first read', () => {
        expect(rowsSettled({ bank: 'getting_ready' })).toBe(false)
        expect(rowsSettled({ bank: 'works', ars: 'unknown' })).toBe(false)
        expect(rowsSettled({ bank: 'action_needed', ars: 'available' })).toBe(true)
    })
})

describe('verifiedEventState', () => {
    it('sends the values the funnels read before the shared words', () => {
        const cases = [
            ['available', 'ready'],
            ['works', 'ready'],
            ['not_set_up', 'open'],
            ['not-asked', 'open'],
            ['not_available', 'open'],
            ['under_review', 'review'],
            ['action_needed', 'action'],
            ['not_approved', 'refused'],
        ] as const
        for (const [state, value] of cases) {
            expect(verifiedEventState(state, false)).toBe(value)
            expect(verifiedEventState(state, true)).toBe(value)
        }
    })
    it('sends loading while a row opens or has no answer, then what the row became after the wait', () => {
        expect(verifiedEventState('getting_ready', false)).toBe('loading')
        expect(verifiedEventState('getting_ready', true)).toBe('review')
        expect(verifiedEventState('unknown', false)).toBe('loading')
        expect(verifiedEventState('unknown', true)).toBe('open')
    })
    it('adds a value for each state the old page had none for', () => {
        expect(verifiedEventState('closed', false)).toBe('closed')
        expect(verifiedEventState('paused', false)).toBe('paused')
        expect(verifiedEventState('before-id-check', false)).toBe('before-id-check')
    })
    it('maps every shown row by method', () => {
        expect(verifiedEventStates({ bank: 'works', ars: 'under_review' }, false)).toEqual({
            bank: 'ready',
            ars: 'review',
        })
    })
})

describe('verifiedPageAccess', () => {
    it('shows the page only to a verified identity', () => {
        expect(verifiedPageAccess('verified', false)).toBe('show')
    })
    it('waits for the user read and for a check the read has not caught up with', () => {
        expect(verifiedPageAccess(undefined, false)).toBe('wait')
        expect(verifiedPageAccess('processing', false)).toBe('wait')
    })
    it('sends anyone else Home, and a check still processing after the wait', () => {
        for (const status of ['not_started', 'action_required', 'failed'] as const)
            expect(verifiedPageAccess(status, false)).toBe('leave')
        expect(verifiedPageAccess('processing', true)).toBe('leave')
    })
    it('stops waiting on a missing status once the wait is over', () => {
        expect(verifiedPageAccess(undefined, true)).toBe('leave')
    })
    it('waits on a stale read right after this tab saw the approval, then gives up', () => {
        for (const status of ['not_started', 'action_required'] as const) {
            expect(verifiedPageAccess(status, false, true)).toBe('wait')
            expect(verifiedPageAccess(status, true, true)).toBe('leave')
        }
    })
})

describe('the approval signal', () => {
    beforeEach(() => window.sessionStorage.clear())
    it('holds for two minutes after an approval, then lapses', () => {
        expect(identityJustApproved()).toBe(false)
        const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000)
        markIdentityApproved()
        expect(identityJustApproved()).toBe(true)
        now.mockReturnValue(1_000_000 + 2 * 60_000)
        expect(identityJustApproved()).toBe(false)
        now.mockRestore()
    })
})

describe('one visit', () => {
    beforeEach(() => window.sessionStorage.clear())
    const tokenOf = (path: string) => new URL(path, 'https://x').searchParams.get('visit')

    it('treats the way back from a row as the same visit, once', () => {
        const { path, token } = rowReturn('verified')
        expect(tokenOf(path)).toBe(token)
        expect(path).toMatch(/^\/verified\?visit=\d+$/)
        expect(returningFromRow(tokenOf(path))).toBe(true)
        // the same return path opened again is a new visit
        expect(returningFromRow(tokenOf(path))).toBe(false)
    })
    it('counts an opening without the token as a new visit, even after an abandoned row flow', () => {
        rowReturn('verified')
        // the row's flow was left for Home; the page is then opened directly
        expect(returningFromRow(null)).toBe(false)
    })
    it('keeps the bank-ready variant on the way back', () => {
        expect(rowReturn('bank-ready').path).toMatch(/^\/verified\?variant=bank-ready&visit=\d+$/)
    })
})
