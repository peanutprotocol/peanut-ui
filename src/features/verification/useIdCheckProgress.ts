'use client'

import { useQuery } from '@tanstack/react-query'
import { useOptionalAuth } from '@/context/authContext'
import {
    opensFlow,
    paperworkVerificationPlanQuery,
    paperworkVerificationQuestionsQuery,
} from '@/features/paperwork-verification/usePaperworkVerificationStart'

/**
 * The server's reads behind the "ID check" card's steps (`nextIdCheckStep`): the plan, and the questions with their
 * saved answers once the plan opens them. The start on the same card loads the same two queries.
 */
export function useIdCheckProgress(open: boolean) {
    const userId = useOptionalAuth()?.user?.user.userId
    const { data: plan } = useQuery(paperworkVerificationPlanQuery(userId))
    const { data: questions } = useQuery({
        ...paperworkVerificationQuestionsQuery(userId),
        enabled: open && !!userId && opensFlow(plan),
        retry: false,
        // the server counts each read as a step view; a new visit reads again
        refetchOnWindowFocus: false,
    })
    return { plan, questions }
}
