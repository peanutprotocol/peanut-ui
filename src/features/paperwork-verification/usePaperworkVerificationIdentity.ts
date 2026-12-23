'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { startPaperworkVerificationIdentity } from '@/app/actions/kyc-paperwork-verification'
import type {
    PaperworkVerificationDocument,
    PaperworkVerificationStepId,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import type { KycAttemptSession } from '@/app/actions/types/kyc-workflow.types'
import { useOptionalAuth } from '@/context/authContext'
import { forgetAnswerDraft } from './answerDraft'

type Session = {
    attemptId: string
    document?: PaperworkVerificationDocument
    token: string
    sdkConfig: KycAttemptSession['sdkConfig'] | undefined
    beforeDispatch?: () => boolean
}
export type IdentityStartOutcome =
    | { kind: 'busy' }
    | { kind: 'existing-verification' }
    | { kind: 'residence-not-supported' }
    | { kind: 'opened'; attemptId: string }
    | { kind: 'document-required'; message?: string }
    | { kind: 'document-not-allowed'; message?: string }
    | { kind: 'questions-missing'; step: PaperworkVerificationStepId | null; message?: string }
    | { kind: 'complete'; message?: string }
    | { kind: 'failed'; message?: string }

/** The server's preselected ID, so Sumsub never shows its own document list; a reopen without a pick gets the saved one. */
const preselected = (sdkConfig: KycAttemptSession['sdkConfig'] | undefined) =>
    sdkConfig?.documentDefinitions?.IDENTITY ? sdkConfig : undefined

/**
 * The ID + selfie session of the Smart Paperwork Verification attempt. The document picked at
 * the ID picker only preselects it in Sumsub; a token refresh mints again with
 * the same pick.
 */
export function usePaperworkVerificationIdentity({
    onExistingVerification,
    onResidenceNotSupported,
    candidateAttemptId,
}: {
    onExistingVerification?: () => void
    onResidenceNotSupported?: () => void
    candidateAttemptId?: string
} = {}) {
    const userId = useOptionalAuth()?.user?.user.userId
    const [session, setSession] = useState<Session | null>(null)
    const [busy, setBusy] = useState(false)
    const [documentRequired, setDocumentRequired] = useState(false)
    const busyRef = useRef(false)
    const sessionRef = useRef<Session | null>(null)
    const attemptIdRef = useRef<string | null>(null)
    const generation = useRef(0)
    useEffect(
        () => () => {
            generation.current += 1
        },
        []
    )

    const open = useCallback(
        async (
            attemptId: string,
            document?: PaperworkVerificationDocument,
            beforeDispatch?: () => boolean
        ): Promise<IdentityStartOutcome> => {
            if (busyRef.current) return { kind: 'busy' }
            const active = generation.current
            setDocumentRequired(false)
            busyRef.current = true
            setBusy(true)
            try {
                const result = await (beforeDispatch
                    ? startPaperworkVerificationIdentity(attemptId, document, beforeDispatch)
                    : startPaperworkVerificationIdentity(attemptId, document))
                if (active !== generation.current || beforeDispatch?.() === false) return { kind: 'failed' }
                if (result.kind !== 'session') return result
                if (candidateAttemptId && result.session.attemptId !== candidateAttemptId) return { kind: 'failed' }
                // The ID check opens only once every answer is saved.
                if (!candidateAttemptId) forgetAnswerDraft(userId)
                const next = {
                    attemptId: result.session.attemptId,
                    document,
                    beforeDispatch,
                    token: result.session.token,
                    sdkConfig: preselected(result.session.sdkConfig),
                }
                sessionRef.current = next
                attemptIdRef.current = next.attemptId
                setSession(next)
                return { kind: 'opened', attemptId: next.attemptId }
            } finally {
                busyRef.current = false
                setBusy(false)
            }
        },
        [candidateAttemptId, userId]
    )

    const refreshToken = useCallback(async () => {
        const current = sessionRef.current
        if (!current) throw new Error('No verification session')
        const result = await (current.beforeDispatch
            ? startPaperworkVerificationIdentity(current.attemptId, current.document, current.beforeDispatch)
            : startPaperworkVerificationIdentity(current.attemptId, current.document))
        if (sessionRef.current !== current || current.beforeDispatch?.() === false)
            throw new Error('Verification session closed')
        if (result.kind === 'existing-verification' || result.kind === 'residence-not-supported') {
            sessionRef.current = null
            setSession(null)
            if (result.kind === 'existing-verification') onExistingVerification?.()
            else onResidenceNotSupported?.()
        }
        if (result.kind === 'document-required' || result.kind === 'document-not-allowed') {
            sessionRef.current = null
            setSession(null)
            setDocumentRequired(true)
        }
        if (result.kind !== 'session' || (candidateAttemptId && result.session.attemptId !== candidateAttemptId))
            throw new Error('Failed to refresh verification token')
        sessionRef.current = {
            ...current,
            attemptId: result.session.attemptId,
            token: result.session.token,
            sdkConfig: preselected(result.session.sdkConfig) ?? current.sdkConfig,
        }
        attemptIdRef.current = result.session.attemptId
        setSession(sessionRef.current)
        return result.session.token
    }, [candidateAttemptId, onExistingVerification, onResidenceNotSupported])

    const close = useCallback(() => {
        generation.current += 1
        sessionRef.current = null
        setSession(null)
    }, [])

    return { session, busy, open, refreshToken, close, documentRequired, attemptIdRef }
}
