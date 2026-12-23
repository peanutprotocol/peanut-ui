'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { useModalsContext } from '@/context/ModalsContext'
import { useTranslations } from 'next-intl'
import { LIMITS_COPY, type OverLimitAction } from '../utils'

/** the primary button of an amount screen while the blocking limits card shows (see overLimitAction) */
export default function OverLimitButton({
    action,
    onIncreaseLimits,
    loading,
    error,
    submitted,
}: {
    action: OverLimitAction
    onIncreaseLimits?: () => void
    loading?: boolean
    /** why the request did not start */
    error?: string | null
    /** the request went in without another screen */
    submitted?: boolean
}) {
    const t = useTranslations('limits')
    const tCommon = useTranslations('common')
    const { openSupportWithMessage } = useModalsContext()
    const increase = action === 'increase' && !!onIncreaseLimits
    return (
        <div className="flex w-full flex-col gap-4">
            <Button
                variant="primary"
                shadowSize="4"
                className="w-full"
                data-testid="over-limit-action"
                loading={increase && loading}
                // a second tap while the request starts would send a second request
                disabled={increase && loading}
                onClick={increase ? onIncreaseLimits : () => openSupportWithMessage(LIMITS_COPY.SUPPORT_MESSAGE)}
            >
                {increase ? t('increase.cta') : tCommon('contactSupport')}
            </Button>
            {increase && error && <Callout priority="error">{error}</Callout>}
            {increase && !error && submitted && <Callout priority="info">{t('provider.increaseUnderReview')}</Callout>}
        </div>
    )
}
