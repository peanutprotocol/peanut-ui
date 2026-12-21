'use client'

import { useId, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import Badge from '@/components/Global/Badges/Badge'
import { Icon } from '@/components/Global/Icons/Icon'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
import { Tooltip } from '@/components/Tooltip'
import { friendOfferProgress } from '@/features/rewards/v3/rewardsView'
import { useRewardsFormat } from '@/features/rewards/v3/useRewardsFormat'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { MyFriendOffer } from '@/services/rewards'

interface FriendOfferCardProps {
    offer: MyFriendOffer
    nowMs?: number
    onClose: () => void
}

/**
 * home attention card for an invited friend's $10 back progress: bar-only progress toward the
 * first-spend target, unlocking badge + ds tooltip once reached, or pending review status; tap opens /rewards
 */
export default function FriendOfferCard({ offer, nowMs, onClose }: FriendOfferCardProps) {
    const t = useReferralOfferTranslations('home.carousel')
    const tRewards = useReferralOfferTranslations('referralRewards')
    const router = useRouter()
    const tooltipId = useId()
    const { compactMoney, calendarDay, localCalendarDay } = useRewardsFormat()
    const { targetUsd, percent, timing } = friendOfferProgress(offer, nowMs ?? Date.now())

    const rewardText = compactMoney(offer.rewardUsd)
    const targetText = compactMoney(targetUsd)
    const endDay = calendarDay(offer.spendEndDate)

    let title: ReactNode
    let description: string
    if (offer.state === 'IN_PROGRESS') {
        title = t('friendOffer.title', { reward: rewardText, target: targetText })
        description = t('friendOffer.desc', { day: endDay })
    } else if (offer.state === 'LOCKED') {
        title = (
            <span className="inline-flex flex-wrap items-center gap-1.5">
                <span>{t('friendOffer.rewardTitle', { reward: rewardText })}</span>
                <Badge status="pending" customText={tRewards('stateLocked')} />
                <Tooltip
                    content={tRewards('unlockingTooltip')}
                    position="bottom"
                    triggerTestId="home-friend-offer-unlocking-tooltip"
                    id={tooltipId}
                >
                    {/* 16px icon stays visually compact; pseudo-element expands hit area to 44x44px */}
                    <button
                        type="button"
                        aria-label={tRewards('stateLocked')}
                        aria-describedby={tooltipId}
                        className="relative inline-flex items-center justify-center rounded-sm text-foreground-primary after:absolute after:-inset-3.5 focus-visible:outline-[3px] focus-visible:outline-action-focus"
                    >
                        <Icon name="info" size={16} />
                    </button>
                </Tooltip>
            </span>
        )
        description =
            timing?.kind === 'tomorrow'
                ? tRewards('unlocksTomorrow')
                : timing?.kind === 'day'
                  ? tRewards('unlocksOnDay', { day: localCalendarDay(timing.at) })
                  : tRewards('unlocksSoon')
    } else {
        title = t('friendOffer.inReviewTitle', { reward: rewardText })
        description = t('friendOffer.inReviewDesc')
    }

    return (
        <CarouselCTA
            title={title}
            description={description}
            progress={percent}
            concept="rewards"
            onClose={onClose}
            onClick={() => router.push('/rewards')}
        />
    )
}
