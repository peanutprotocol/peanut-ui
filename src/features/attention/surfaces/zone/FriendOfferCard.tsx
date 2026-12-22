'use client'

import type { ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import Badge from '@/components/Global/Badges/Badge'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
import { friendOfferProgress } from '@/features/rewards/v3/rewardsView'
import { useRewardsFormat } from '@/features/rewards/v3/useRewardsFormat'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { MyFriendOffer } from '@/services/rewards'

interface FriendOfferCardProps {
    offer: MyFriendOffer
    nowMs?: number
    onActed?: () => void
    onClose: () => void
}

/**
 * home attention card for an invited friend's $10 back progress: bar-only progress toward the
 * first-spend target, on-the-way badge with ready timing once reached, or pending review status; tap opens /rewards
 */
export default function FriendOfferCard({ offer, nowMs, onActed, onClose }: FriendOfferCardProps) {
    const t = useReferralOfferTranslations('home.carousel')
    const tRewards = useReferralOfferTranslations('referralRewards')
    const router = useRouter()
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
            <span className="inline-flex flex-wrap items-center gap-1">
                <span>{t('friendOffer.rewardTitle', { reward: rewardText })}</span>
                <Badge status="pending" customText={tRewards('stateLocked')} />
            </span>
        )
        description =
            timing?.kind === 'tomorrow'
                ? tRewards('unlocksTomorrowPeriod')
                : timing?.kind === 'day'
                  ? tRewards('unlocksOnDayPeriod', { day: localCalendarDay(timing.at) })
                  : tRewards('unlocksSoonPeriod')
    } else {
        title = t('friendOffer.inReviewTitle', { reward: rewardText })
        description = t('friendOffer.inReviewDesc')
    }

    return (
        <CarouselCTA
            title={title}
            description={description}
            progress={offer.state === 'IN_PROGRESS' ? percent : undefined}
            concept="rewards"
            onClose={onClose}
            onClick={() => {
                onActed?.()
                router.push('/rewards')
            }}
        />
    )
}
