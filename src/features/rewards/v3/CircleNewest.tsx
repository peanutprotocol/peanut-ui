'use client'

import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { InvitedFriend } from '@/services/rewards'
import { CIRCLE_MAX_FRIENDS, circleHiddenFriends } from './rewardsView'

/**
 * under the circle when it leaves friends out: how many it draws, the list holds them all. the api orders friends
 * active first, so the caption does not say "newest"
 */
export function CircleNewest({ friends }: { friends: InvitedFriend[] }) {
    const t = useReferralOfferTranslations('referralRewards')
    if (circleHiddenFriends(friends) === 0) return null
    return (
        <p className="text-body-s text-foreground-secondary" data-testid="rewards-circle-newest">
            {t('circleShowing', { shown: CIRCLE_MAX_FRIENDS, total: friends.length })}
        </p>
    )
}
