'use client'

import * as Sentry from '@sentry/nextjs'
import posthog from 'posthog-js'
import { useCallback, useReducer, useRef } from 'react'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { type AccountRestoreAnswer, restoreAccount } from '@/services/account-restore'
import { accountRestoreOfferOf } from '@/utils/account-restore-offer'
import { ACCOUNT_RESTORE_IDLE, accountRestoreNotice, accountRestoreTransition, restoreOffered } from './account-restore'

/** The screens that offer a restore, for analytics. */
export type AccountRestoreSurface = 'landing' | 'signup'

/** The restore of a self-deleted account, as useAccountRestore returns it. */
export type AccountRestore = ReturnType<typeof useAccountRestore>

/**
 * Restores a self-deleted account from a log-in screen (TASK-26084). The screen reports its log-ins
 * (`loginStarted`) and a deleted-account failure (`accountDeleted`); Restore sends the token and, once the account
 * is live, runs the screen's own `logIn`: a second passkey prompt, which now succeeds. The transitions are in
 * account-restore.ts.
 */
export function useAccountRestore({ surface, logIn }: { surface: AccountRestoreSurface; logIn: () => Promise<void> }) {
    const [state, dispatch] = useReducer(accountRestoreTransition, ACCOUNT_RESTORE_IDLE)
    const stateRef = useRef(state)
    stateRef.current = state
    // A second tap in the same frame still reads `offered`; the latch keeps it to one request.
    const inFlightRef = useRef(false)

    const loginStarted = useCallback(() => dispatch({ type: 'login-started' }), [])

    /** A log-in found a deleted account. Returns true when the API offered a restore. */
    const accountDeleted = useCallback(
        (error: unknown): boolean => {
            const offer = accountRestoreOfferOf(error)
            if (offer) posthog.capture(ANALYTICS_EVENTS.ACCOUNT_RESTORE_OFFERED, { surface })
            dispatch({ type: 'account-deleted', offer })
            return offer !== null
        },
        [surface]
    )

    /** Restores the account and logs in. Resolves with the API's answer, or 'failed' when none came. */
    const restore = async (): Promise<AccountRestoreAnswer | 'failed' | null> => {
        const current = stateRef.current
        if (current.step !== 'offered' || inFlightRef.current) return null
        inFlightRef.current = true
        try {
            dispatch({ type: 'restore-started' })
            posthog.capture(ANALYTICS_EVENTS.ACCOUNT_RESTORE_STARTED, { surface })
            let answer: AccountRestoreAnswer
            try {
                answer = await restoreAccount(current.offer.token)
            } catch (error) {
                Sentry.captureException(error, { tags: { error_type: 'account_restore_failed' } })
                posthog.capture(ANALYTICS_EVENTS.ACCOUNT_RESTORE_FAILED, { surface, reason: 'network' })
                dispatch({ type: 'restore-failed' })
                return 'failed'
            }
            dispatch({ type: 'restore-answered', answer })
            if (answer !== 'restored') {
                posthog.capture(ANALYTICS_EVENTS.ACCOUNT_RESTORE_FAILED, {
                    surface,
                    reason: answer === 'invalid-token' ? 'invalid_token' : 'not_restorable',
                })
                return answer
            }
            posthog.capture(ANALYTICS_EVENTS.ACCOUNT_RESTORE_SUCCEEDED, { surface })
            await logIn()
            dispatch({ type: 'login-settled' })
            return answer
        } finally {
            inFlightRef.current = false
        }
    }

    return {
        notice: accountRestoreNotice(state),
        /** The last moment a restore works (ISO 8601), while the restore is offered. */
        deadline: 'offer' in state ? state.offer.deadline : null,
        /** Restore account replaces the screen's usual action. */
        offered: restoreOffered(state),
        /** The restore, or the log-in after it, is running. */
        busy: state.step === 'restoring' || state.step === 'restored',
        loginStarted,
        accountDeleted,
        restore,
    }
}
