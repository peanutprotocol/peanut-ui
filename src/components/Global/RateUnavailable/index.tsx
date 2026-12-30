'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { useTranslations } from 'next-intl'

interface RateUnavailableProps {
    onRetry: () => void
    className?: string
    /** What could not be read, when it is not an exchange rate. */
    message?: string
}

/**
 * Recovery affordance for a failed FX-rate fetch. Every flow that prices in a
 * local currency needs one: the rate hook only refetches when the currency code
 * changes, so without a retry the user is stranded until they leave the screen.
 */
const RateUnavailable = ({ onRetry, className, message }: RateUnavailableProps) => {
    const t = useTranslations('errors')
    const tCommon = useTranslations('common')

    return (
        <div className={className}>
            {/* dev shipped this on ErrorAlert; that component is retired here — Callout is the branch mapping */}
            <Callout priority="error">{message ?? t('rateUnavailable')}</Callout>
            <Button variant="secondary" shadowSize="4" icon="retry" size="medium" onClick={onRetry} className="mt-4">
                {tCommon('retry')}
            </Button>
        </div>
    )
}

export default RateUnavailable
