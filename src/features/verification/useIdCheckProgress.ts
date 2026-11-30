'use client'

import { useQuery } from '@tanstack/react-query'
import { useOptionalAuth } from '@/context/authContext'
import {
    opensFlow,
    paperworkVerificationPlanQuery,
    paperworkVerificationQuestionsQuery,
} from '@/features/paperwork-verification/usePaperworkVerificationStart'

/** `read` once every read the steps need is in; `loading` before; `failed` when one of them could not be read. */
type IdCheckProgressRead = 'loading' | 'read' | 'failed'

// a read that holds data counts, even when a later refetch failed
const readOf = (wanted: boolean, data: unknown, isError: boolean): IdCheckProgressRead =>
    !wanted || data !== undefined ? 'read' : isError ? 'failed' : 'loading'

/**
 * The server's reads behind the "ID check" card's steps (`nextIdCheckStep`): the plan, and the questions with their
 * saved answers once the plan opens them. The start on the same card loads the same two queries.
 */
export function useIdCheckProgress(open: boolean) {
    const userId = useOptionalAuth()?.user?.user.userId
    const plan = useQuery(paperworkVerificationPlanQuery(userId))
    const questionsWanted = open && !!userId && opensFlow(plan.data)
    const questions = useQuery({
        ...paperworkVerificationQuestionsQuery(userId),
        enabled: questionsWanted,
        retry: false,
        // the server counts each read as a step view; a new visit reads again
        refetchOnWindowFocus: false,
    })
    const planRead = readOf(!!userId, plan.data, plan.isError)
    return {
        plan: plan.data,
        questions: questions.data,
        read: planRead === 'read' ? readOf(questionsWanted, questions.data, questions.isError) : planRead,
    }
}
