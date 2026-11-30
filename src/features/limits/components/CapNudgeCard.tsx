'use client'

import { useContext, useLayoutEffect } from 'react'
import { CapNudgeCtaContext } from '../cap-nudge-cta-context'
import { useCapNudge } from '../useCapNudge'
import CapNudgeNotice from './CapNudgeNotice'

/**
 * The Manteca cap-nudge as an attention surface: the notice and its own Sumsub SDK. The Providers and
 * limits drawer shows the same notice in Manteca's info drawer, with the SDK mounted outside the drawers.
 */
export default function CapNudgeCard() {
    const flow = useCapNudge()

    const reportCta = useContext(CapNudgeCtaContext)
    useLayoutEffect(() => {
        reportCta(flow.showsCta)
        return () => reportCta(false)
    }, [reportCta, flow.showsCta])

    if (!flow.nudge) return null
    return (
        <>
            <CapNudgeNotice flow={flow} onVerify={() => void flow.start()} />
            {flow.sdk}
        </>
    )
}
