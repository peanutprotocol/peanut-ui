'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import Card from '@/components/Global/Card'
import type { useCapNudge } from '../useCapNudge'

/**
 * What the Manteca cap-nudge says: at the monthly limit, the description and "Increase limits"; once the
 * document is in, the review line with no control. Nothing without a nudge.
 */
export default function CapNudgeNotice({
    flow,
    onVerify,
    descriptionOverride,
}: {
    flow: Pick<ReturnType<typeof useCapNudge>, 'nudge' | 'showsCta' | 'isStarting' | 'error'>
    onVerify: () => void
    /** optional description for proactive close-to-limit nudges (avoids "You've hit your monthly limit") */
    descriptionOverride?: string
}) {
    const t = useTranslations('limits.capNudge')
    if (!flow.nudge) return null

    if (!flow.showsCta) {
        return (
            <Card position="solo" className="p-4">
                <p className="text-body-s text-foreground-secondary">{t('underReview')}</p>
            </Card>
        )
    }

    return (
        <Card position="solo" className="space-y-3 p-4">
            <p className="text-body-s text-foreground-secondary">{descriptionOverride ?? t('description')}</p>
            <Button
                data-testid="cap-nudge-verify"
                className="w-full"
                shadowSize="4"
                onClick={onVerify}
                loading={flow.isStarting}
                disabled={flow.isStarting}
            >
                {t('cta')}
            </Button>
            {flow.error && <p className="text-center text-body-xs text-foreground-error">{flow.error}</p>}
        </Card>
    )
}
