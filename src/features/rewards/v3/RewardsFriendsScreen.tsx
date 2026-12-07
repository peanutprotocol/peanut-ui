'use client'

import { useState } from 'react'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import { REFERRAL_V3_IOS_SHOWS_MONEY, REFERRAL_V3_OFFER_STOPPED } from '@/constants/referral-v3.consts'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import type { InvitedFriend } from '@/services/rewards'
import { useNativePlatform } from '@/utils/native-platform'
import { FriendSheet } from './FriendSheet'
import { InvitedFriendsList } from './InvitedFriendsList'
import { RewardsLoadFailed } from './RewardsLoadFailed'
import { friendRewardTotals, rewardsOfferStopped, rewardsShowMoney } from './rewardsView'
import { useRewards } from './useRewards'

/** people invited: every friend, from rewards' "See all"; the same rows and friend sheet as the rewards screen */
export function RewardsFriendsScreen() {
    const t = useAppTranslations('referralRewards')
    const { isIOSNative } = useNativePlatform()
    // a deep link has no rewards entry in history to go back to
    const onBack = useSafeBack('/rewards')
    const [friend, setFriend] = useState<InvitedFriend | null>(null)
    const { query, noUser, retry } = useRewards()
    const { data, isPending, isError } = query

    if (isError || noUser) return <RewardsLoadFailed title={t('peopleInvited')} onPrev={onBack} onRetry={retry} />
    if (isPending) return <Loading variant="mascot" />

    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={t('peopleInvited')} onPrev={onBack} />
                <InvitedFriendsList friends={data.friends} onSelect={setFriend} />
            </PageStack>
            <FriendSheet
                friend={friend}
                totals={friend ? friendRewardTotals(friend.id, data.rewards) : null}
                showMoney={rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)}
                offerStopped={rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED)}
                onClose={() => setFriend(null)}
            />
        </PageContainer>
    )
}
