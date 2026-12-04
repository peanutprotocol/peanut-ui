'use client'

import Image from 'next/image'
import STAR_STRAIGHT_ICON from '@/assets/icons/starStraight.svg'
import { Card } from '@/components/0_Bruddle/Card'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { type TierInfo } from '@/services/services.types'
import { shortenPoints } from '@/utils/format.utils'
import { getNextTier, getTierProgressPercent, getTierSticker } from './tier.utils'

/** tier sticker, points total and the bar to the next tier, at the head of badges & points. */
export const PointsTierCard = ({ tierInfo }: { tierInfo: TierInfo }) => {
    const t = useAppTranslations('badges')
    const { currentTier, totalPoints } = tierInfo
    const { number, suffix } = shortenPoints(totalPoints)
    // at the top tier the sticker and the number carry the card: a full bar says nothing
    const nextTier = getNextTier(tierInfo)

    return (
        <Card className="items-center gap-4 p-6" data-testid="points-tier-card">
            <Image
                src={getTierSticker(currentTier)}
                alt={t('points.tierAlt', { tier: currentTier })}
                width={112}
                height={112}
            />
            <div className="flex w-full flex-col gap-2">
                <div className="flex items-center justify-center gap-2">
                    <Image src={STAR_STRAIGHT_ICON} alt="" width={20} height={20} />
                    <p className="text-heading-s">
                        {t('points.total', { value: `${number}${suffix}`, count: totalPoints })}
                    </p>
                </div>
                {nextTier && (
                    <>
                        <div className="flex items-center gap-2">
                            <ProgressBar
                                value={getTierProgressPercent(totalPoints, nextTier.threshold)}
                                fillClassName="bg-action-primary"
                            />
                            <Image
                                src={getTierSticker(nextTier.tier)}
                                alt={t('points.tierAlt', { tier: nextTier.tier })}
                                width={28}
                                height={28}
                            />
                        </div>
                        <p className="text-center text-body-xs text-foreground-secondary">
                            {t('points.toNextTier', { count: nextTier.pointsToGo })}
                        </p>
                    </>
                )}
            </div>
        </Card>
    )
}
