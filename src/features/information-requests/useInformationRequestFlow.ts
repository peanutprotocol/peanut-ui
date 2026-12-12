'use client'

import { useAuth } from '@/context/authContext'
import { initialValues, withEmploymentStatus } from '@/features/paperwork-verification/paperworkVerification.utils'
import { fetchInformationRequest, sendInformationRequestAnswers } from '@/services/information-requests'
import { useQuery } from '@tanstack/react-query'
import { parseAsString, useQueryStates } from 'nuqs'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
    forgetAnswerFields,
    forgetAnswerTexts,
    keepAnswerFields,
    keepAnswerTexts,
    readAnswerFields,
    readAnswerTexts,
    type AnswerFields,
    type AnswerTexts,
} from './answerTextDraft'
import { imageSize } from './imageSize'
import {
    afterCheck,
    afterSend,
    answersToSend,
    fileProblem,
    filesLeft,
    flowStep,
    imageTooSmall,
    measurable,
    refusedByProvider,
    stepParam,
    type FileProblem,
    type FlowStep,
    type SendStatus,
} from './requestFlow'

/** The URL holds the request and the step only: the answers stay in session storage and in memory. */
export const INFORMATION_REQUEST_PARAMS = {
    request: parseAsString,
    step: parseAsString,
}

export const INFORMATION_REQUEST_QUERY_KEY = 'information-request'

/**
 * One request, answered one item per step (mono projects/bridge-rfis.md 3.4, 3.5 and 9.1). The typed text
 * is kept for the session; the files stay in memory until the one send carries everything. This hook owns
 * the send's status; `requestFlow.ts` holds its transitions.
 */
export function useInformationRequestFlow() {
    const [{ request: requestId, step: stepValue }, setParams] = useQueryStates(INFORMATION_REQUEST_PARAMS)
    const { userId, fetchUser } = useAuth()
    const query = useQuery({
        queryKey: [INFORMATION_REQUEST_QUERY_KEY, requestId],
        queryFn: () => fetchInformationRequest(requestId!),
        enabled: !!requestId,
    })
    const request = query.data
    const items = useMemo(() => request?.items ?? [], [request])
    const step = flowStep(stepValue, items.length)

    const [texts, setTexts] = useState<AnswerTexts>({})
    const [fieldDrafts, setFieldDrafts] = useState<AnswerFields>({})
    const [files, setFiles] = useState<Record<string, File[]>>({})
    const [fileError, setFileError] = useState<{ itemId: string; problem: FileProblem } | null>(null)
    const [fieldErrors, setFieldErrors] = useState<Record<string, Record<string, string>>>({})
    const [sendStatus, setStatus] = useState<SendStatus>({ kind: 'ready' })
    const hydratedScopeRef = useRef<string | null>(null)
    const scopeKey = userId && requestId ? `${userId}:${requestId}` : null

    useEffect(() => {
        hydratedScopeRef.current = null
        setTexts({})
        setFieldDrafts({})
        setFiles({})
        setFileError(null)
        setFieldErrors({})
        setStatus({ kind: 'ready' })
    }, [userId, requestId])

    // Hydrate once per (userId, requestId) when request.version lands so a later version bump from
    // `items_changed` in the same session keeps the user's in-memory answers intact.
    useEffect(() => {
        if (!scopeKey || !request?.version) return
        if (hydratedScopeRef.current === scopeKey) return
        hydratedScopeRef.current = scopeKey
        setTexts(readAnswerTexts(userId, requestId, request.version))
        setFieldDrafts(readAnswerFields(userId, requestId, request.version))
    }, [scopeKey, userId, requestId, request?.version])
    // a refusal the API recorded holds after a reload too: the user must not answer and send again
    const status: SendStatus =
        sendStatus.kind === 'ready' && request && refusedByProvider(request) ? { kind: 'refused' } : sendStatus
    const sending = useRef(false)
    const [isSending, setIsSending] = useState(false)

    const setText = useCallback(
        (itemId: string, text: string) =>
            setTexts((current) => {
                const next = { ...current, [itemId]: text }
                keepAnswerTexts(userId, requestId, next, request?.version)
                return next
            }),
        [userId, requestId, request?.version]
    )

    const fields = useMemo<AnswerFields>(() => {
        const out: AnswerFields = {}
        for (const item of items) {
            if (!item.fields?.length) continue
            const defaults = initialValues(item.fields, request?.residence ?? null)
            out[item.id] = { ...defaults, ...fieldDrafts[item.id] }
        }
        return out
    }, [items, request?.residence, fieldDrafts])

    const setField = useCallback(
        (itemId: string, key: string, value: string) => {
            const itemFields = items.find((item) => item.id === itemId)?.fields
            setFieldDrafts((current) => {
                const defaults = itemFields ? initialValues(itemFields, request?.residence ?? null) : {}
                const merged = { ...defaults, ...current[itemId] }
                const updated =
                    key === 'employmentStatus' && itemFields
                        ? withEmploymentStatus(itemFields, merged, value)
                        : { ...merged, [key]: value }
                const next = { ...current, [itemId]: updated }
                keepAnswerFields(userId, requestId, next, request?.version)
                return next
            })
            setFieldErrors((current) => {
                const itemErrors = current[itemId]
                if (!itemErrors || !(key in itemErrors)) return current
                const { [key]: _removed, ...rest } = itemErrors
                return { ...current, [itemId]: rest }
            })
        },
        [items, request?.residence, request?.version, requestId, userId]
    )

    /**
     * Adds the files the provider takes, up to the item's cap (default 3); the first one it does not take says why.
     * A JPG or PNG too small to read is refused here, so the user does not learn it at send time.
     */
    const addFiles = useCallback(
        async (itemId: string, picked: readonly File[]) => {
            const checked = await Promise.all(
                picked.map(async (file): Promise<{ file: File; problem: FileProblem | null }> => {
                    const problem = fileProblem(file)
                    if (problem || !measurable(file)) return { file, problem }
                    return { file, problem: imageTooSmall(await imageSize(file)) ? 'image_too_small' : null }
                })
            )
            const problem = checked.find((entry) => entry.problem)?.problem ?? null
            setFileError(problem ? { itemId, problem } : null)
            const accepted = checked.filter((entry) => !entry.problem).map((entry) => entry.file)
            if (!accepted.length) return
            const itemMaxFiles = items.find((item) => item.id === itemId)?.maxFiles
            setFiles((current) => {
                const held = current[itemId] ?? []
                return { ...current, [itemId]: [...held, ...accepted.slice(0, filesLeft(held, itemMaxFiles))] }
            })
        },
        [items]
    )

    const removeFile = useCallback((itemId: string, index: number) => {
        setFileError(null)
        setFiles((current) => ({ ...current, [itemId]: (current[itemId] ?? []).filter((_, at) => at !== index) }))
    }, [])

    const goTo = useCallback((next: FlowStep) => void setParams({ step: stepParam(next) }), [setParams])

    const finish = useCallback(() => {
        forgetAnswerTexts(userId, requestId)
        forgetAnswerFields(userId, requestId)
        setTexts({})
        setFieldDrafts({})
        setFileError(null)
        setFieldErrors({})
        setFiles({})
        // the accounts' word comes from `/users/me`: read it again, so every row says Under review
        void fetchUser()
        setStatus({ kind: 'sent' })
        goTo({ kind: 'sent' })
    }, [fetchUser, goTo, requestId, userId])

    /** Reads the request again before any other send: the answers may have arrived, or the items changed. */
    const check = useCallback(
        async (after: 'unknown' | 'changed') => {
            setStatus({ kind: 'checking', after })
            const read = await query.refetch()
            const next = afterCheck(after, read.isError ? 'read_failed' : (read.data ?? null))
            if (next.kind === 'sent') finish()
            else setStatus(next)
        },
        [finish, query]
    )

    /** The one send: every answer in one request, and at most one send at a time. */
    const send = useCallback(async () => {
        if (!request || sending.current) return
        sending.current = true
        setIsSending(true)
        try {
            const outcome = await sendInformationRequestAnswers(request, answersToSend(items, texts, files, fields))
            const { status: next, itemProblem, itemFieldErrors } = afterSend(outcome)
            if (next.kind === 'sent') return finish()
            if (itemProblem) {
                setFileError(itemProblem)
                const index = items.findIndex((item) => item.id === itemProblem.itemId)
                if (index >= 0) goTo({ kind: 'item', index })
            }
            if (itemFieldErrors) {
                setFieldErrors((current) => ({ ...current, [itemFieldErrors.itemId]: itemFieldErrors.fieldErrors }))
                const index = items.findIndex((item) => item.id === itemFieldErrors.itemId)
                if (index >= 0) goTo({ kind: 'item', index })
            }
            if (next.kind === 'checking') return void (await check(next.after))
            setStatus(next)
        } finally {
            sending.current = false
            setIsSending(false)
        }
    }, [check, fields, files, finish, goTo, items, request, texts])

    return {
        requestId,
        request,
        isLoading: !!requestId && query.isLoading,
        isError: query.isError,
        retryRead: query.refetch,
        items,
        step,
        goTo,
        texts,
        setText,
        fields,
        setField,
        fieldErrors,
        files,
        addFiles,
        removeFile,
        fileError,
        status,
        isSending: isSending || status.kind === 'checking',
        send,
        /** after a failed check: read the request again, never send again */
        checkAgain: () => status.kind === 'check_failed' && void check(status.after),
    }
}
