'use client'

import { formatFiniteDisplay } from '@/utils/currency'

import { useCountUp } from '@/hooks/useCountUp'
import { useTranslations } from 'next-intl'
import { formatPoints } from '@/utils/format.utils'

interface InviteePointsBadgeProps {
    points: number
    inView: boolean
    /** usd earned from this invitee (rewards v2) — shown instead of points when available */
    lifetimeEarnedUsd?: number
    /** false leaves the points out: only the usd earned shows, or nothing when there is none (decision D9) */
    showPoints?: boolean
}

/** Invitee badge — primary: $ earned, secondary: points. Same stacked pattern as TransactionCard. */
const InviteePointsBadge = ({ points, inView, lifetimeEarnedUsd, showPoints = true }: InviteePointsBadgeProps) => {
    const t = useTranslations('rewards')
    const animated = useCountUp(points, { duration: 1.2, enabled: inView })
    const pointsLabel = t('pointsAbbrev', { count: points })

    if (lifetimeEarnedUsd !== undefined && (lifetimeEarnedUsd > 0 || !Number.isFinite(lifetimeEarnedUsd))) {
        return (
            <div className="flex flex-col items-end">
                <span className="font-semibold">
                    {formatFiniteDisplay(lifetimeEarnedUsd, 'en-US', {
                        style: 'currency',
                        currency: 'USD',
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                        useGrouping: false,
                    })}
                </span>
                {showPoints && (
                    <span className="text-body-s text-foreground-secondary">
                        +{formatPoints(animated)} {pointsLabel}
                    </span>
                )}
            </div>
        )
    }

    if (!showPoints) return null
    return (
        <p className="text-foreground-secondary">
            +{formatPoints(animated)} {pointsLabel}
        </p>
    )
}

export default InviteePointsBadge
