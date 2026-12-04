'use client'

import type { InformationRequestSummary } from '@/services/information-requests.types'
import { useFormatter, useTranslations } from 'next-intl'

/**
 * "Answer by {deadline}." and what happens after it (ruled by Aleks, mono projects/bridge-rfis.md 3.4): the
 * provider pauses the account (`pause_account`), or the request closes. Null without a readable
 * deadline: nothing true can be said then.
 */
export function useDeadlineLine(request: Pick<InformationRequestSummary, 'deadline' | 'onExpiry'> | undefined) {
    const t = useTranslations('informationRequest')
    const format = useFormatter()
    if (!request?.deadline) return null
    const parsed = new Date(request.deadline)
    if (Number.isNaN(parsed.getTime())) return null
    // UTC, as the other deadline line: a date-only deadline parses at UTC midnight
    const deadline = format.dateTime(parsed, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    return t(request.onExpiry === 'pause_account' ? 'deadlinePause' : 'deadlineClose', { deadline })
}
