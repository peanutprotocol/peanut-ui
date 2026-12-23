import type { AccountRestoreAnswer } from '@/services/account-restore'
import type { AccountRestoreOffer } from '@/utils/account-restore-offer'

/**
 * The restore of a self-deleted account on a log-in screen (TASK-26084), as one transition table.
 *
 * A log-in that finds a deleted account opens it: `offered` when the API sent a restore token, else `not-restorable`.
 * Restore sends the token. On a 200 the account is live (`restored`) and the screen logs in again; that log-in ends
 * the flow. A 401 means the token expired (`expired`: log in again for a new one); a 409 means the account cannot
 * return (`not-restorable`). A request that got no answer keeps the offer, so the person can try again.
 */
export type AccountRestoreState =
    | { step: 'idle' }
    | { step: 'not-restorable' }
    | { step: 'offered'; offer: AccountRestoreOffer; failed: boolean }
    | { step: 'restoring'; offer: AccountRestoreOffer }
    | { step: 'restored'; offer: AccountRestoreOffer }
    | { step: 'expired' }

export type AccountRestoreEvent =
    | { type: 'login-started' }
    | { type: 'account-deleted'; offer: AccountRestoreOffer | null }
    | { type: 'restore-started' }
    | { type: 'restore-answered'; answer: AccountRestoreAnswer }
    | { type: 'restore-failed' }
    | { type: 'login-settled' }

export const ACCOUNT_RESTORE_IDLE: AccountRestoreState = { step: 'idle' }

export function accountRestoreTransition(state: AccountRestoreState, event: AccountRestoreEvent): AccountRestoreState {
    switch (event.type) {
        case 'login-started':
            // the restore's own log-in keeps the button busy; any other log-in starts clean
            return state.step === 'restoring' || state.step === 'restored' ? state : ACCOUNT_RESTORE_IDLE
        case 'account-deleted':
            return event.offer ? { step: 'offered', offer: event.offer, failed: false } : { step: 'not-restorable' }
        case 'restore-started':
            return state.step === 'offered' ? { step: 'restoring', offer: state.offer } : state
        case 'restore-answered':
            if (state.step !== 'restoring') return state
            if (event.answer === 'restored') return { step: 'restored', offer: state.offer }
            return event.answer === 'invalid-token' ? { step: 'expired' } : { step: 'not-restorable' }
        case 'restore-failed':
            return state.step === 'restoring' ? { step: 'offered', offer: state.offer, failed: true } : state
        case 'login-settled':
            return state.step === 'restored' ? ACCOUNT_RESTORE_IDLE : state
    }
}

/** What the screen says about the deleted account; null when nothing was found. */
export type AccountRestoreNotice = 'restorable' | 'restore-failed' | 'expired' | 'deleted'

export function accountRestoreNotice(state: AccountRestoreState): AccountRestoreNotice | null {
    switch (state.step) {
        case 'idle':
            return null
        case 'not-restorable':
            return 'deleted'
        case 'expired':
            return 'expired'
        case 'offered':
            return state.failed ? 'restore-failed' : 'restorable'
        case 'restoring':
        case 'restored':
            return 'restorable'
    }
}

/** True while the screen offers Restore account in place of its usual action. */
export const restoreOffered = (state: AccountRestoreState) =>
    state.step === 'offered' || state.step === 'restoring' || state.step === 'restored'
