'use client'

import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useToast } from '@/components/0_Bruddle/Toast'
import { updateUserById } from '@/app/actions/users'
import { USER } from '@/constants/query.consts'
import { useAuth } from '@/context/authContext'
import { useAccountRestore } from '@/features/setup/useAccountRestore'
import { reportEmailSaveFailure } from '@/features/setup/report-email-save-failure'
import { useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { useSignupControl } from '@/features/setup/useSignupControl'
import { useLogin } from '@/hooks/useLogin'
import { useSetupFlow } from '@/hooks/useSetupFlow'
import type { IUserProfile } from '@/interfaces/interfaces'
import { isValidEmail } from '@/utils/format.utils'
import { suggestEmailFix } from './email-typo'
import { addBreadcrumb, captureException } from '@/utils/sentry-lazy'
import {
    classifyPasskeyError,
    getPasskeyErrorCode,
    getPasskeyErrorSetupKey,
    isAlreadyReported,
} from '@/utils/webauthn.utils'

/**
 * What the field shows besides the value: a wrong address, one another account holds (`taken`), a failed save,
 * an account still loading.
 */
export type EmailMode = 'edit' | 'invalid' | 'taken' | 'deleted' | 'failed' | 'not-ready'

export type EmailState =
    | 'default'
    | 'filled'
    | 'invalid'
    | 'already-registered'
    | 'deleted-account'
    | 'save-failed'
    | 'saving'
    | 'not-ready'
    | 'kept-current'

/**
 * The 09 Email step's logic, moved from dev's `Views/Email.tsx`. Redesign differences (contract P4 § 2): Continue
 * waits for a valid address, `invalid` shows on blur, and "Use another email" leaves `already-registered`.
 */
export function useEmailStep() {
    const { user, fetchUser } = useAuth()
    const queryClient = useQueryClient()
    const { notificationEmail, setNotificationEmail, setIsLoading: setSetupLoading } = useSetupFlowContext()
    const { handleNext } = useSetupFlow()
    const [email, setEmail] = useState(notificationEmail || user?.user.email || '')
    const [mode, setMode] = useState<EmailMode>('edit')
    const [saving, setSaving] = useState(false)
    const [keepCurrentEmail, setKeepCurrentEmail] = useState(false)
    // "Log in to that account" opened the new sign-up itself: its passkey was picked, not the older account's
    const [sameAccount, setSameAccount] = useState(false)
    // a log-in answers later: what the field shows by then decides, not what it showed at the tap
    const modeRef = useRef(mode)
    modeRef.current = mode
    const savingRef = useRef(false)
    const saveAttemptsRef = useRef(0)
    const { track, trackOnce, trackError } = useSignupControl()
    // setup/page.tsx owns the post-login redirect and hard-nav fallback on /setup
    const { handleLoginClick, isLoggingIn } = useLogin({ redirect: false })
    const toast = useToast()
    const tSetup = useTranslations('setup')
    // the deleted account behind this email can come back for 30 days: its log-in brings the offer (TASK-26084)
    const accountRestore = useAccountRestore({ surface: 'signup', logIn: logInRestored })

    const valid = isValidEmail(email.trim())
    const canContinue = keepCurrentEmail || (valid && mode !== 'invalid' && mode !== 'taken' && mode !== 'deleted')
    // A hint, not a gate: Continue keeps the address as typed.
    const suggestion = valid && mode === 'edit' && !keepCurrentEmail && !saving ? suggestEmailFix(email) : null

    const state: EmailState = saving
        ? 'saving'
        : keepCurrentEmail
          ? 'kept-current'
          : mode === 'deleted'
            ? 'deleted-account'
            : mode === 'taken'
              ? 'already-registered'
              : mode === 'failed'
                ? 'save-failed'
                : mode === 'invalid'
                  ? 'invalid'
                  : mode === 'not-ready'
                    ? 'not-ready'
                    : valid
                      ? 'filled'
                      : 'default'

    const change = (value: string) => {
        trackOnce('email', 'change')
        trackError('email', null)
        setEmail(value)
        setMode('edit')
        setKeepCurrentEmail(false)
        setSameAccount(false)
        accountRestore.loginStarted()
    }

    const blur = () => {
        const value = email.trim()
        if (mode !== 'edit' || keepCurrentEmail || !value || isValidEmail(value)) return
        setMode('invalid')
        trackError('email', 'invalid')
    }

    const acceptSuggestion = () => {
        if (!suggestion) return
        track('email_suggestion', 'tap')
        change(suggestion)
    }

    // The account is live again before its log-in: a cancelled passkey prompt leaves "Log in to that account".
    function logInRestored() {
        setMode('taken')
        return logIn()
    }

    // "Log in to that account": the passkey sheet; useLogin opens the account of the passkey picked.
    // Not scoped to the signed-in user: that is the new account, and the email belongs to an older one.
    // So the picker also offers the new account's passkey; picking it stays here with a line (Kush, 2026-11-18).
    const logIn = async () => {
        track('log_in', 'tap')
        setSameAccount(false)
        accountRestore.loginStarted()
        try {
            const left = await handleLoginClick({ scopeToUser: false, stayIfUserId: user?.user.userId })
            if (!left) {
                setSameAccount(true)
                trackError('log_in', 'same_account')
            }
        } catch (error) {
            if (getPasskeyErrorCode(error) === 'LOGIN_CANCELED') return
            trackError('log_in', getPasskeyErrorCode(error) ?? classifyPasskeyError(error).code)
            // Only the email of a deleted account asks for this. From an active account's email the passkey picked
            // belongs to another account, so nothing here may offer to restore it.
            if (getPasskeyErrorCode(error) === 'ACCOUNT_DELETED' && modeRef.current === 'deleted') {
                accountRestore.accountDeleted(error)
                return
            }
            const key = getPasskeyErrorSetupKey(error)
            toast.error(key ? tSetup(key) : tSetup('loginFailed'))
            if (!isAlreadyReported(error)) captureException(error)
        }
    }

    const save = async () => {
        if (savingRef.current) return
        const value = email.trim()
        if (!keepCurrentEmail && !isValidEmail(value)) {
            // Enter on a wrong address: the same line as a blur
            if (value) {
                setMode('invalid')
                trackError('email', 'invalid')
            }
            return
        }
        track('continue', 'tap')
        trackError('email', null)
        setMode('edit')
        if (!user?.user.userId) {
            setMode('not-ready')
            trackError('email', 'not_ready')
            return
        }
        savingRef.current = true
        setSaving(true)
        setSetupLoading(true)
        // A protected replacement keeps the confirmed address; drafts survive retryable errors.
        setNotificationEmail(keepCurrentEmail ? user.user.email || '' : value)
        try {
            // updateUserById returns every failure, including a network error after its one retry, as
            // `result.error`. Continue stays enabled after an error, so it retries the save; it never skips it.
            if (!keepCurrentEmail && user.user.email?.trim().toLowerCase() !== value.toLowerCase()) {
                saveAttemptsRef.current += 1
                const result = await updateUserById({ userId: user.user.userId, email: value }).catch(() => ({
                    error: 'request failed',
                    failureKind: 'other' as const,
                    status: undefined,
                }))
                if (result.error) {
                    const code = 'code' in result ? result.code : undefined
                    // check deleted account before matching the legacy error text, since the api keeps
                    // the same error string for safe deploy ordering
                    if (code === 'EMAIL_ON_DELETED_ACCOUNT') {
                        addBreadcrumb({
                            category: 'signup',
                            level: 'info',
                            message: 'Sign-up email belongs to a deleted account',
                        })
                        setMode('deleted')
                        trackError('email', 'deleted_account')
                        return
                    }
                    // Every holder is the taken state, a dormant one too: sign-up never finishes without a saved
                    // email (TASK-25379). EMAIL_IN_USE, or the text alone, is an older API that cannot tell holders apart.
                    const duplicate =
                        code === 'EMAIL_ON_DORMANT_ACCOUNT' ||
                        code === 'EMAIL_ON_ACTIVE_ACCOUNT' ||
                        code === 'EMAIL_IN_USE' ||
                        result.error === 'This email is already associated with another account'
                    const protectedFailure =
                        code === 'STEP_UP_REQUIRED' && result.status === 401
                            ? 'step_up_required'
                            : code === 'EMAIL_VERIFICATION_REQUIRED' ||
                                (result.status === 400 && /(?:email.*(?:verif|code)|verif.*email)/i.test(result.error))
                              ? 'email_verification_required'
                              : code === 'EMAIL_CHANGE_UNAVAILABLE' ||
                                  (result.status === 503 &&
                                      /email.*(?:change|replacement).*(?:unavailable|disabled)/i.test(result.error))
                                ? 'email_replacement_disabled'
                                : undefined
                    if (duplicate) {
                        // A user outcome, not a fault: on the trail, not an error event.
                        addBreadcrumb({
                            category: 'signup',
                            level: 'info',
                            message: 'Sign-up email already registered',
                        })
                    } else {
                        reportEmailSaveFailure({
                            failureKind: protectedFailure ?? result.failureKind,
                            status: result.status,
                            attempt: saveAttemptsRef.current,
                        })
                    }
                    if (protectedFailure && user.user.email?.trim()) {
                        setKeepCurrentEmail(true)
                        setEmail(user.user.email || '')
                        setNotificationEmail(user.user.email || '')
                        trackError('email', protectedFailure)
                        return
                    }
                    setMode(duplicate ? 'taken' : 'failed')
                    trackError('email', duplicate ? 'already_registered' : 'save_failed')
                    return
                }
                // Profile and KYC read this shared account cache. Reflect the acknowledged write even if the
                // background refresh fails.
                queryClient.setQueryData<IUserProfile | null>([USER], (profile) => {
                    if (profile?.user.userId !== user.user.userId) return profile
                    return { ...profile, user: { ...profile.user, email: value } }
                })
                void fetchUser().catch(() => {})
            }
            // A navigation failure is not a failed save: the API already has the email.
            try {
                await handleNext()
            } catch (navigationError) {
                captureException(navigationError)
            }
        } finally {
            savingRef.current = false
            setSaving(false)
            setSetupLoading(false)
        }
    }

    return {
        email,
        mode,
        state,
        valid,
        saving,
        keepCurrentEmail,
        canContinue,
        suggestion,
        change,
        blur,
        acceptSuggestion,
        logIn,
        accountRestore,
        sameAccount,
        isLoggingIn,
        save,
    }
}
