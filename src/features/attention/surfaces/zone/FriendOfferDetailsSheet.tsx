'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { Icon, type IconName } from '@/components/Global/Icons/Icon'
import { useRewardsFormat } from '@/features/rewards/v3/useRewardsFormat'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { HomeFriendOffer } from '@/services/rewards'

interface FriendOfferDetailsSheetProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    offer: HomeFriendOffer
    lockedTiming: string
    children: React.ReactNode
}

export function FriendOfferDetailsSheet({
    open,
    onOpenChange,
    offer,
    lockedTiming,
    children,
}: FriendOfferDetailsSheetProps) {
    const t = useReferralOfferTranslations('home.carousel')
    const tRewards = useReferralOfferTranslations('referralRewards')
    const tCommon = useTranslations('common')
    const { calendarDay } = useRewardsFormat()
    const inProgress = offer.state === 'IN_PROGRESS'
    const detailRow = (icon: IconName, text: string) => (
        <div className="flex items-start gap-3">
            <Icon name={icon} size={20} className="mt-0.5 shrink-0" />
            <p className="text-body-m text-foreground-primary">{text}</p>
        </div>
    )

    return (
        <Drawer open={open} onOpenChange={onOpenChange}>
            <DrawerContent className="py-4">
                <div className="flex flex-col gap-4" data-testid="home-friend-offer-details">
                    {children}
                    {inProgress && detailRow('credit-card', tRewards('howStep1Body'))}
                    {inProgress && detailRow('gift', t('friendOffer.desc', { day: calendarDay(offer.spendEndDate) }))}
                    {offer.state === 'LOCKED' && detailRow('clock', lockedTiming)}
                    {offer.state === 'IN_REVIEW'
                        ? detailRow('clock', tRewards('underReviewBody'))
                        : detailRow('clock', tRewards('unlockingTooltip'))}
                    <Button variant="primary" className="w-full" onClick={() => onOpenChange(false)}>
                        {tCommon('gotIt')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
