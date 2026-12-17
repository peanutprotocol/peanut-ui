import {
    ACCOUNT_RESTORE_IDLE,
    type AccountRestoreEvent,
    type AccountRestoreState,
    accountRestoreNotice,
    accountRestoreTransition,
    restoreOffered,
} from '../account-restore'

const offer = { token: 'restore-token', deadline: '2027-01-15T10:00:00.000Z' }
const OFFERED: AccountRestoreState = { step: 'offered', offer, failed: false }
const RESTORING: AccountRestoreState = { step: 'restoring', offer }
const RESTORED: AccountRestoreState = { step: 'restored', offer }

const run = (events: AccountRestoreEvent[], from: AccountRestoreState = ACCOUNT_RESTORE_IDLE) =>
    events.reduce(accountRestoreTransition, from)

describe('account restore transitions (TASK-26084)', () => {
    it('a deleted account with an offer is restorable; one without is deleted for good', () => {
        expect(run([{ type: 'account-deleted', offer }])).toEqual(OFFERED)
        expect(run([{ type: 'account-deleted', offer: null }])).toEqual({ step: 'not-restorable' })
    })

    it('restore → 200 → the log-in that follows settles back to idle', () => {
        const restored = run([{ type: 'restore-started' }, { type: 'restore-answered', answer: 'restored' }], OFFERED)
        expect(restored).toEqual(RESTORED)
        // the restore's own log-in keeps the restore busy until it settles
        expect(run([{ type: 'login-started' }], restored)).toEqual(RESTORED)
        expect(run([{ type: 'login-started' }, { type: 'login-settled' }], restored)).toEqual(ACCOUNT_RESTORE_IDLE)
    })

    it('a 401 expires the offer; a 409 falls back to deleted for good', () => {
        expect(run([{ type: 'restore-answered', answer: 'invalid-token' }], RESTORING)).toEqual({ step: 'expired' })
        expect(run([{ type: 'restore-answered', answer: 'not-restorable' }], RESTORING)).toEqual({
            step: 'not-restorable',
        })
    })

    it('a request that got no answer keeps the offer, so Restore works again', () => {
        const failed = run([{ type: 'restore-failed' }], RESTORING)
        expect(failed).toEqual({ step: 'offered', offer, failed: true })
        expect(run([{ type: 'restore-started' }], failed)).toEqual(RESTORING)
    })

    it('a new log-in clears every notice except a running restore', () => {
        for (const state of [OFFERED, { step: 'expired' }, { step: 'not-restorable' }] as AccountRestoreState[]) {
            expect(run([{ type: 'login-started' }], state)).toEqual(ACCOUNT_RESTORE_IDLE)
        }
        expect(run([{ type: 'login-started' }], RESTORING)).toEqual(RESTORING)
    })

    it('ignores an answer or a start that does not belong to the current step', () => {
        expect(run([{ type: 'restore-started' }])).toEqual(ACCOUNT_RESTORE_IDLE)
        expect(run([{ type: 'restore-answered', answer: 'restored' }], OFFERED)).toEqual(OFFERED)
        expect(run([{ type: 'restore-failed' }], OFFERED)).toEqual(OFFERED)
        expect(run([{ type: 'login-settled' }], OFFERED)).toEqual(OFFERED)
    })

    it.each([
        [ACCOUNT_RESTORE_IDLE, null, false],
        [{ step: 'not-restorable' }, 'deleted', false],
        [OFFERED, 'restorable', true],
        [{ ...OFFERED, failed: true }, 'restore-failed', true],
        [RESTORING, 'restorable', true],
        [RESTORED, 'restorable', true],
        [{ step: 'expired' }, 'expired', false],
    ] as [AccountRestoreState, string | null, boolean][])(
        '%j says %s and offers Restore: %s',
        (state, notice, offered) => {
            expect(accountRestoreNotice(state)).toBe(notice)
            expect(restoreOffered(state)).toBe(offered)
        }
    )
})
