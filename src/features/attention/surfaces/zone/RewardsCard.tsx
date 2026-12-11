'use client'

import { useRouter } from 'next/navigation'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
import { useBalanceVisibility } from '@/features/home/useBalanceVisibility'
import { REFERRAL_V3_IOS_SHOWS_MONEY } from '@/constants/referral-v3.consts'
import { useRewards } from '@/features/rewards/v3/useRewards'
import { useRewardsFormat } from '@/features/rewards/v3/useRewardsFormat'
import { useRewardsV3ScreenFrom } from '@/features/rewards/v3/useRewardsV3Screen'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useNativePlatform } from '@/utils/native-platform'
import { useAttention } from '../../AttentionProvider'
import type { ZoneSurfaceProps } from '../../types'

// a close hides the card this long, then it returns; a changed balance returns it sooner (TASK-25833).
// a tap only opens rewards and keeps the card, so users do not read it as the program going away.
// the card snoozes itself, so the wait holds whatever catalogue the api serves and a close is not recorded as a
// dismissal. the catalogue's expiryDays: 7 (api#2540) is for a card dismissed before this: it returns too
const RETURN_AFTER_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The way from Home to Rewards: names the balance of a user on the new rewards, unless the user hid balances
 * or it has not loaded. A user on the old rewards has a pending amount that payments do not spend, so that
 * card keeps the copy without an amount.
 */
export default function RewardsCard({ onAction, onSnoozed }: ZoneSurfaceProps) {
    // the same ios gate as the rewards screen, so both show money or both show points
    const t = useReferralOfferTranslations('home.carousel')
    const router = useRouter()
    const { money } = useRewardsFormat()
    const { state } = useAttention()
    const { isBalanceHidden } = useBalanceVisibility(state.userId ?? undefined)
    const { isIOSNative } = useNativePlatform()
    const usd = state.rewardsPendingUsd
    // Home's own GET /rewards answer (same query key), so the card adds no request
    const onNewRewards = useRewardsV3ScreenFrom(useRewards().query.data)
    // no dollars while ios shows points; then the card keeps the copy without an amount
    const named = onNewRewards && usd !== undefined && !isBalanceHidden && (REFERRAL_V3_IOS_SHOWS_MONEY || !isIOSNative)
    const rest = () => onSnoozed(Date.now() + RETURN_AFTER_MS)
    return (
        <CarouselCTA
            title={named ? t('rewards.titleAmount', { amount: money(usd) }) : t('rewards.title')}
            description={named ? t('rewards.descriptionSpend') : t('rewards.description')}
            concept="rewards"
            onClose={rest}
            onClick={() => {
                onAction?.({ cta: 'open_rewards' })
                router.push('/rewards')
            }}
        />
    )
}
