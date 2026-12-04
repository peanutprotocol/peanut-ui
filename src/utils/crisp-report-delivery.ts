import type { CrispInitPayload } from '@/constants/crisp'

const SENT_REPORTS_KEY = 'crisp_sent_report_ids'

function readSent(): Set<string> {
    try {
        const raw = sessionStorage.getItem(SENT_REPORTS_KEY)
        const ids: unknown = raw ? JSON.parse(raw) : []
        return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [])
    } catch {
        return new Set()
    }
}

function rememberSent(sent: Set<string>): void {
    try {
        sessionStorage.setItem(SENT_REPORTS_KEY, JSON.stringify([...sent].slice(-20)))
    } catch {
        // storage blocked: the in-memory set still stops a resend from this proxy
    }
}

/**
 * Sends an explicit report as the user's own chat message once the Crisp session is up.
 *
 * A prefilled composer is not delivery: a user who closes the chat without pressing send leaves no
 * conversation, and nobody sees the report. Only a report the user sent on purpose (`reportId`, from the
 * Peanut helper's "Send to support") goes this way; a plain "contact support" topic stays in the composer
 * and the `support_topic` row, because the app never speaks for a user who has not asked to send.
 *
 * Each report goes once: the id is remembered for the tab, so a payload refresh or a remounted proxy
 * cannot send it again. Web only; the native Crisp plugin has no send.
 */
export function createReportDelivery(push: (command: unknown[]) => void) {
    let sessionLoaded = false
    let pending: { id: string; text: string } | null = null
    let sent: Set<string> | null = null
    const sentIds = () => (sent ??= readSent())

    const flush = () => {
        if (!sessionLoaded || !pending) return
        const { id, text } = pending
        pending = null
        if (sentIds().has(id)) return
        sentIds().add(id)
        rememberSent(sentIds())
        push(['do', 'message:send', ['text', text]])
    }

    return {
        offer(payload: CrispInitPayload | null | undefined) {
            if (!payload?.reportId || !payload.prefilledMessage || sentIds().has(payload.reportId)) return
            pending = { id: payload.reportId, text: payload.prefilledMessage }
            flush()
        },
        markSessionLoaded() {
            sessionLoaded = true
            flush()
        },
    }
}
