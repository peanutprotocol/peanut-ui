'use client'

import { useRouter } from 'next/navigation'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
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
 * Home attention card for an invited friend's $10 back progress: shows spend remaining toward the
 * first-spend target, locked unlock timing once reached, or pending review status; tap opens /rewards
 */
export default function FriendOfferCard({ offer, nowMs, onClose }: FriendOfferCardProps) {
    const t = useReferralOfferTranslations('home.carousel')
    const router = useRouter()
    const { compactMoney, calendarDay, localCalendarDay } = useRewardsFormat()
    const { spentUsd, targetUsd, remainingUsd, percent, timing } = friendOfferProgress(offer, nowMs ?? Date.now())

    const rewardText = compactMoney(offer.rewardUsd)
    const targetText = compactMoney(targetUsd)
    const endDay = calendarDay(offer.spendEndDate)

    let title: string
    let description: string
    if (offer.state === 'IN_PROGRESS') {
        title = t('friendOffer.title', { reward: rewardText, target: targetText })
        description =
            spentUsd > 0
                ? t('friendOffer.descRemaining', { remaining: compactMoney(remainingUsd), day: endDay })
                : t('friendOffer.descZero', { target: targetText, day: endDay })
    } else if (offer.state === 'LOCKED') {
        title =
            timing?.kind === 'tomorrow'
                ? t('friendOffer.lockedTomorrow', { reward: rewardText })
                : timing?.kind === 'day'
                  ? t('friendOffer.lockedDay', { reward: rewardText, day: localCalendarDay(timing.at) })
                  : t('friendOffer.lockedSoon', { reward: rewardText })
        description = t('friendOffer.lockedDesc', { target: targetText })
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
