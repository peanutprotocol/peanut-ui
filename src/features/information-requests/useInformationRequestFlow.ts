'use client'

import { useAuth } from '@/context/authContext'
import { fetchInformationRequest, sendInformationRequestAnswers } from '@/services/information-requests'
import type { SendOutcome } from '@/services/information-requests.types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { parseAsString, useQueryStates } from 'nuqs'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { forgetAnswerTexts, keepAnswerTexts, readAnswerTexts, type AnswerTexts } from './answerTextDraft'
import { answersToSend, fileProblem, filesLeft, flowStep, stepParam, type FlowStep } from './requestFlow'

/** The URL holds the request and the step only: the answers stay in session storage and in memory. */
export const INFORMATION_REQUEST_PARAMS = {
    request: parseAsString,
    step: parseAsString,
}

export const INFORMATION_REQUEST_QUERY_KEY = 'information-request'

/**
 * One request, answered one item per step (mono projects/bridge-rfis.md 3.4 and 3.5). The typed text is
 * kept for the session; the files stay in memory until the one send carries everything.
 */
export function useInformationRequestFlow() {
    const [{ request: requestId, step: stepValue }, setParams] = useQueryStates(INFORMATION_REQUEST_PARAMS)
    const { userId, fetchUser } = useAuth()
    const queryClient = useQueryClient()
    const query = useQuery({
        queryKey: [INFORMATION_REQUEST_QUERY_KEY, requestId],
        queryFn: () => fetchInformationRequest(requestId!),
        enabled: !!requestId,
    })
    const items = useMemo(() => query.data?.items ?? [], [query.data])
    const step = flowStep(stepValue, items.length)

    const [texts, setTexts] = useState<AnswerTexts>({})
    // the account is known after the first render: the session's draft loads then
    useEffect(() => setTexts(readAnswerTexts(userId, requestId)), [userId, requestId])
    const [files, setFiles] = useState<Record<string, File[]>>({})
    const [fileError, setFileError] = useState<{ itemId: string; problem: 'too_large' | 'wrong_type' } | null>(null)

    const setText = useCallback(
        (itemId: string, text: string) =>
            setTexts((current) => {
                const next = { ...current, [itemId]: text }
                keepAnswerTexts(userId, requestId, next)
                return next
            }),
        [userId, requestId]
    )

    /** Adds the files the provider takes, up to three an item; the first one it does not take says why. */
    const addFiles = useCallback((itemId: string, picked: readonly File[]) => {
        const problem = picked.map(fileProblem).find((found) => found !== null) ?? null
        setFileError(problem ? { itemId, problem } : null)
        const accepted = picked.filter((file) => fileProblem(file) === null)
        if (!accepted.length) return
        setFiles((current) => {
            const held = current[itemId] ?? []
            return { ...current, [itemId]: [...held, ...accepted.slice(0, filesLeft(held))] }
        })
    }, [])

    const removeFile = useCallback((itemId: string, index: number) => {
        setFileError(null)
        setFiles((current) => ({ ...current, [itemId]: (current[itemId] ?? []).filter((_, at) => at !== index) }))
    }, [])

    const goTo = useCallback((next: FlowStep) => void setParams({ step: stepParam(next) }), [setParams])

    const send = useMutation<SendOutcome>({
        mutationFn: () => sendInformationRequestAnswers(query.data!, answersToSend(items, texts, files)),
        onSuccess: (outcome) => {
            if (outcome.kind !== 'sent') return
            forgetAnswerTexts(userId, requestId)
            setFiles({})
            // the account's word comes from `/users/me`: read it again, so every row says Under review
            void fetchUser()
            void queryClient.invalidateQueries({ queryKey: [INFORMATION_REQUEST_QUERY_KEY, requestId] })
            goTo({ kind: 'sent' })
        },
    })

    return {
        requestId,
        request: query.data,
        isLoading: !!requestId && query.isLoading,
        isError: query.isError,
        retryRead: query.refetch,
        items,
        step,
        goTo,
        texts,
        setText,
        files,
        addFiles,
        removeFile,
        fileError,
        send,
    }
}
