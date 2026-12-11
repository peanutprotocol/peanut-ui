'use client'

import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { MESSAGE_PARAM, readMessageType } from '@/utils/notification-message'
import { UTM_MEDIUMS } from '@/utils/utm.utils'
import { useSelectedLayoutSegment } from 'next/navigation'
import { parseAsString, useQueryStates } from 'nuqs'
import posthog from 'posthog-js'
import { useEffect } from 'react'

/**
 * Records an email click as `notification_clicked` with the message it came from: email links carry
 * `msg=<event type>` and `utm_medium=email`. A push tap is recorded by the OneSignal click listener, so a link
 * without `utm_medium=email` records nothing here. `msg` is cleared right after, so a refresh does not count the
 * click twice; the UTM tags stay for the page view. Renders nothing.
 */
const EmailClickCapture = () => {
    const [{ msg, utm_medium, support }, setQuery] = useQueryStates({
        [MESSAGE_PARAM]: parseAsString,
        utm_medium: parseAsString,
        support: parseAsString,
    })
    // null only on the root page: on native, a full load at a deep link boots there and routes on (RootRedirect)
    const segment = useSelectedLayoutSegment()

    useEffect(() => {
        if (!msg) return
        const message = readMessageType(msg)
        if (message && utm_medium === UTM_MEDIUMS.EMAIL) {
            posthog.capture(ANALYTICS_EVENTS.NOTIFICATION_CLICKED, { msg: message, channel: UTM_MEDIUMS.EMAIL })
        }
    }, [msg, utm_medium])

    useEffect(() => {
        if (!msg) return
        // SupportDeepLink removes msg with support=open in one router write; a write here would cancel it
        if (support === 'open') return
        // a write now would cancel the root page's navigation and leave a blank screen (TASK-25775)
        if (segment === null) return
        void setQuery({ [MESSAGE_PARAM]: null })
    }, [msg, support, segment, setQuery])

    return null
}

export default EmailClickCapture
