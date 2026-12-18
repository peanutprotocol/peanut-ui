'use client'

import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import Badge from '@/components/Global/Badges/Badge'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { MyFriendOffer } from '@/services/rewards'
import { friendOfferProgress } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface FriendOfferProgressCardProps {
    offer: MyFriendOffer
}

/**
 * friend-side $10 back progress on /rewards: shows spend progress toward the first-spend target,
 * locked unlock timing once reached, or review status when held
 */
export function FriendOfferProgressCard({ offer }: FriendOfferProgressCardProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { compactMoney, calendarDay } = useRewardsFormat()
    const { spentUsd, targetUsd, percent, timing } = friendOfferProgress(offer, Date.now())

    const rewardText = compactMoney(offer.rewardUsd)
    const targetText = compactMoney(targetUsd)
    const spentText = compactMoney(spentUsd)

    let subtext: string
    if (offer.state === 'IN_PROGRESS') {
        subtext = t('friendOfferInvitedBy', {
            inviter: offer.inviterHandle,
            day: calendarDay(offer.spendEndDate),
        })
    } else if (offer.state === 'LOCKED') {
        subtext =
            timing?.kind === 'tomorrow'
                ? t('unlocksTomorrowPeriod')
                : timing?.kind === 'day'
                  ? t('unlocksOnDayPeriod', { day: calendarDay(timing.at) })
                  : t('unlocksSoonPeriod')
    } else {
        subtext = t('underReviewBody')
    }

    return (
        <Card
            className="w-full divide-y divide-dashed divide-border-default px-4 py-0"
            data-testid="rewards-friend-offer"
        >
            <div className="pb-3">
                {offer.state === 'IN_PROGRESS' ? (
                    <DataRow
                        wrapLabel
                        label={
                            <span className="text-body-m-semibold text-foreground-primary">
                                {t('friendOfferTitle', { reward: rewardText, target: targetText })}
                            </span>
                        }
                        value={t('friendOfferProgressAmount', { spent: spentText, target: targetText })}
                    />
                ) : (
                    <DataRow
                        wrapLabel
                        label={
                            <span className="text-label-l text-foreground-primary">
                                {t('stepMilestoneForSpent', { reward: rewardText, spend: targetText })}
                            </span>
                        }
                        value={
                            <Badge
                                status={offer.state === 'LOCKED' ? 'pending' : 'processing'}
                                customText={t(offer.state === 'LOCKED' ? 'stateLocked' : 'statePending')}
                            />
                        }
                    />
                )}
                <div
                    role="progressbar"
                    aria-label={t('friendNextProgress', { percent })}
                    aria-valuenow={percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                >
                    <ProgressBar value={percent} fillClassName="bg-action-primary" />
                </div>
                <p className="mt-2 text-body-xs text-foreground-secondary">{subtext}</p>
            </div>
        </Card>
    )
}
