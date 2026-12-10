'use client'

import { useRouter } from 'next/navigation'
import CarouselCTA from '@/components/Home/HomeCarouselCTA/CarouselCTA'
import { useBalanceVisibility } from '@/features/home/useBalanceVisibility'
import { REFERRAL_V3_IOS_SHOWS_MONEY } from '@/constants/referral-v3.consts'
import { useRewardsFormat } from '@/features/rewards/v3/useRewardsFormat'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useNativePlatform } from '@/utils/native-platform'
import { useAttention } from '../../AttentionProvider'
import type { ZoneSurfaceProps } from '../../types'

// a tap or a close hides the card this long, then it returns; a changed balance returns it sooner (TASK-25833).
// a snooze from the card, not policy.expiryDays: the api catalogue owns the policy and has no expiry for this ask
const RETURN_AFTER_MS = 7 * 24 * 60 * 60 * 1000

/** The way from Home to Rewards: names the balance, unless the user hid balances or it has not loaded. */
export default function RewardsCard({ onAction, onSnoozed }: ZoneSurfaceProps) {
    // the same ios gate as the rewards screen, so both show money or both show points
    const t = useReferralOfferTranslations('home.carousel')
    const router = useRouter()
    const { money } = useRewardsFormat()
    const { state } = useAttention()
    const { isBalanceHidden } = useBalanceVisibility(state.userId ?? undefined)
    const { isIOSNative } = useNativePlatform()
    const usd = state.rewardsPendingUsd
    // no dollars while ios shows points; then the card keeps the copy without an amount
    const named = usd !== undefined && !isBalanceHidden && (REFERRAL_V3_IOS_SHOWS_MONEY || !isIOSNative)
    const rest = () => onSnoozed(Date.now() + RETURN_AFTER_MS)
    return (
        <CarouselCTA
            title={named ? t('rewards.titleAmount', { amount: money(usd) }) : t('rewards.title')}
            description={named ? t('rewards.descriptionSpend') : t('rewards.description')}
            concept="rewards"
            onClose={rest}
            onClick={() => {
                onAction?.({ cta: 'open_rewards' })
                rest()
                router.push('/rewards')
            }}
        />
    )
}
