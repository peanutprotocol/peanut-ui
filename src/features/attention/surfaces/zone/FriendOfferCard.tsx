'use client'

import { useState } from 'react'
import { useBalanceVisibility } from '@/features/home/useBalanceVisibility'
import { useAttention } from '../../AttentionProvider'
import { FriendOfferDetailsSheet } from './FriendOfferDetailsSheet'
import { Card } from '@/components/0_Bruddle/Card'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import Badge from '@/components/Global/Badges/Badge'
import { DrawerTitle } from '@/components/Global/Drawer'
import { Icon } from '@/components/Global/Icons/Icon'
import { CarouselDismissButton } from '@/components/Home/HomeCarouselCTA/CarouselDismissButton'
import { friendOfferProgress } from '@/features/rewards/v3/rewardsView'
import { useRewardsFormat } from '@/features/rewards/v3/useRewardsFormat'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { MyFriendOffer } from '@/services/rewards'

interface FriendOfferCardProps {
    offer: MyFriendOffer
    nowMs?: number
    onActed?: () => void
    onClose: () => void
}

/**
 * home attention card for an invited friend's first-spend reward: the target and reward with an info icon, the
 * spent and remaining amounts under the bar; the on-the-way badge with ready timing once reached, or the review
 * status. a tap opens a sheet with the details (card or QR, the real spend deadline, the unlock wait) on Home
 */
export default function FriendOfferCard({ offer, nowMs, onActed, onClose }: FriendOfferCardProps) {
    const t = useReferralOfferTranslations('home.carousel')
    const tRewards = useReferralOfferTranslations('referralRewards')
    const { triggerHaptic } = useAppHaptic()
    const { state } = useAttention()
    const { isBalanceHidden } = useBalanceVisibility(state.userId ?? undefined)
    const { compactMoney, localCalendarDay } = useRewardsFormat()
    const [detailsOpen, setDetailsOpen] = useState(false)
    const { spentUsd, remainingUsd, targetUsd, percent, timing } = friendOfferProgress(offer, nowMs ?? Date.now())

    const rewardText = compactMoney(offer.rewardUsd)
    const targetText = compactMoney(targetUsd)
    const inProgress = offer.state === 'IN_PROGRESS'
    const locked = offer.state === 'LOCKED'

    const title = inProgress
        ? t('friendOffer.title', { reward: rewardText, target: targetText })
        : t('friendOffer.rewardTitle', { reward: rewardText })
    const badge = inProgress ? null : (
        <Badge
            status={locked ? 'pending' : 'processing'}
            customText={tRewards(locked ? 'stateLocked' : 'statePending')}
        />
    )
    const lockedTiming =
        timing?.kind === 'tomorrow'
            ? tRewards('unlocksTomorrowPeriod')
            : timing?.kind === 'day'
              ? tRewards('unlocksOnDayPeriod', { day: localCalendarDay(timing.at) })
              : tRewards('unlocksSoonPeriod')

    // only the running offer has a bar; a reached target shows its badge and status line instead
    // The remaining amount and even the bar width can reveal the size of a payment.
    const progress = inProgress && state.userId && !isBalanceHidden && (
        <div className="flex w-full flex-col gap-2">
            <div role="progressbar" aria-label={title} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                <ProgressBar value={percent} fillClassName="bg-action-primary" />
            </div>
            <div className="flex w-full items-center justify-between gap-2 text-body-xs text-foreground-secondary">
                <span>{tRewards('stepSpent', { spend: compactMoney(spentUsd) })}</span>
                <span data-testid="home-friend-offer-remaining">
                    {tRewards('remainingToSpend', { amount: compactMoney(remainingUsd) })}
                </span>
            </div>
        </div>
    )

    const openDetails = () => {
        triggerHaptic()
        onActed?.()
        setDetailsOpen(true)
    }

    return (
        <>
            <Card className="relative p-4" data-testid="home-friend-offer">
                {/* one native button for the whole card: tab focus, enter and space open the details */}
                <button
                    type="button"
                    onClick={openDetails}
                    aria-haspopup="dialog"
                    className="flex w-full flex-col gap-2 rounded-sm text-start focus-visible:outline-[3px] focus-visible:outline-action-focus"
                >
                    {/* the close button sits over the top-right corner, so the title row stops short of it */}
                    <span className="flex flex-wrap items-center gap-1 pr-6 text-label-l text-foreground-primary">
                        <span>{title}</span>
                        {inProgress ? <Icon name="info" size={20} className="shrink-0" /> : badge}
                    </span>
                    {inProgress ? (
                        progress
                    ) : (
                        <span className="text-body-xs text-foreground-secondary">
                            {locked ? lockedTiming : t('friendOffer.inReviewDesc')}
                        </span>
                    )}
                </button>
                <CarouselDismissButton label={t('closeTitled', { title })} onClick={onClose} />
            </Card>

            <FriendOfferDetailsSheet
                open={detailsOpen}
                onOpenChange={setDetailsOpen}
                offer={offer}
                lockedTiming={lockedTiming}
            >
                <div className="flex flex-wrap items-center gap-2">
                    <DrawerTitle>{title}</DrawerTitle>
                    {badge}
                </div>
                {progress}
            </FriendOfferDetailsSheet>
        </>
    )
}
