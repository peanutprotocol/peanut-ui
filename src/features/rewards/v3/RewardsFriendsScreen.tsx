'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { Card } from '@/components/0_Bruddle/Card'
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
import {
    CIRCLE_MAX_FRIENDS,
    circleGraph,
    circleHiddenFriends,
    friendRewardTotals,
    rewardsOfferStopped,
    rewardsShowMoney,
} from './rewardsView'
import { useRewards } from './useRewards'

const InvitesGraph = dynamic(() => import('@/components/Global/InvitesGraph'), { ssr: false })

/**
 * people invited, from rewards' "See all": the circle of friends, then every friend with the same rows and
 * friend sheet as the rewards screen (the circle left the rewards home in Konrad's review, TASK-25297)
 */
export function RewardsFriendsScreen() {
    const t = useAppTranslations('referralRewards')
    const { isIOSNative } = useNativePlatform()
    // a deep link has no rewards entry in history to go back to
    const onBack = useSafeBack('/rewards')
    const [friend, setFriend] = useState<InvitedFriend | null>(null)
    const { query, noUser, retry } = useRewards()
    const { data, isPending, isError } = query
    // one graph per response: a new object would restart the force layout whenever a sheet opens or closes
    const { circle, circleHidden } = useMemo(
        () => ({
            circle: data ? circleGraph(data.friends) : null,
            circleHidden: data ? circleHiddenFriends(data.friends) : 0,
        }),
        [data]
    )

    if (isError || noUser) return <RewardsLoadFailed title={t('peopleInvited')} onPrev={onBack} onRetry={retry} />
    if (isPending) return <Loading variant="mascot" />
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED)

    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={t('peopleInvited')} onPrev={onBack} />
                {/* keyboard and screen reader users reach the same friends in the list below */}
                {circle && (
                    <Card role="group" aria-label={t('circleTitle')} className="overflow-hidden p-0">
                        <InvitesGraph
                            minimal
                            data={circle}
                            height={250}
                            backgroundColor="var(--color-background-default)"
                            // no labels, so no inviter heart either: names show only in the friend sheet
                            showUsernames={false}
                            // circle nodes carry no activity dates; with the filter on, every edge
                            // and label would draw in the faint inactive style
                            activityFilter={{ activityDays: 30, enabled: false, hideInactive: false }}
                            onNodeClick={(node) => setFriend(data.friends.find((f) => f.id === node.id) ?? null)}
                        />
                    </Card>
                )}
                {circleHidden > 0 && (
                    <p className="text-body-s text-foreground-secondary" data-testid="rewards-circle-newest">
                        {t('circleNewest', { count: CIRCLE_MAX_FRIENDS })}
                    </p>
                )}
                <InvitedFriendsList
                    friends={data.friends}
                    showMoney={showMoney}
                    offerStopped={offerStopped}
                    onSelect={setFriend}
                />
            </PageStack>
            <FriendSheet
                friend={friend}
                totals={friend ? friendRewardTotals(friend.id, data.rewards) : null}
                showMoney={showMoney}
                offerStopped={offerStopped}
                onClose={() => setFriend(null)}
            />
        </PageContainer>
    )
}
