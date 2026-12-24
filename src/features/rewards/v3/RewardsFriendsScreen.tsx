'use client'

import { useState } from 'react'
import { Button } from '@/components/0_Bruddle/Button'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Card } from '@/components/0_Bruddle/Card'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import { Section } from '@/components/0_Bruddle/Section'
import { Icon } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { REFERRAL_V3_IOS_SHOWS_MONEY, REFERRAL_V3_OFFER_STOPPED } from '@/constants/referral-v3.consts'
import { useReferralOfferForMe } from '@/hooks/useReferralOfferForMe'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useSelfPerson } from '@/lib/person/useSelfPerson'
import type { InvitedFriend } from '@/services/rewards'
import { useNativePlatform } from '@/utils/native-platform'
import { CircleGraph } from './CircleGraph'
import { CircleInfo } from './CircleLegend'
import { REWARDS_NAV_TITLE_CLASSES } from './RewardsInfoButton'
import { CircleNewest } from './CircleNewest'
import { FriendSheet } from './FriendSheet'
import { InvitedFriendsList } from './InvitedFriendsList'
import { RewardsLoadFailed } from './RewardsLoadFailed'
import {
    earnedFromFriendsUsd,
    friendFacts,
    rewardsOfferStopped,
    rewardsShowMoney,
    sortInvitedFriends,
} from './rewardsView'
import { useRewards } from './useRewards'
import { useRewardsFormat } from './useRewardsFormat'

/** the full-screen circle the expand button opens */
const REWARDS_CIRCLE_PATH = '/rewards/friends/circle'

/**
 * people invited, from the header of that name on rewards: what the user earned from friends, the circle (expand
 * opens Your circle), then every friend with smart sort and FriendSheet (Konrad's mock, TASK-25297)
 */
export function RewardsFriendsScreen() {
    const t = useReferralOfferTranslations('referralRewards')
    const { money } = useRewardsFormat()
    const { isIOSNative } = useNativePlatform()
    const offerLive = useReferralOfferForMe()
    const me = useSelfPerson()
    // a deep link has no rewards entry in history to go back to
    const onBack = useSafeBack('/rewards')
    const [friend, setFriend] = useState<InvitedFriend | null>(null)
    const { query, noUser, retry } = useRewards({ refresh: true })
    const { data, isPending, isError } = query

    if (isError || noUser) return <RewardsLoadFailed title={t('peopleInvited')} onPrev={onBack} onRetry={retry} />
    if (isPending)
        return (
            <PageContainer>
                <PageStack>
                    <NavHeader title={t('peopleInvited')} onPrev={onBack} />
                    <SkeletonList count={5} chevron />
                </PageStack>
            </PageContainer>
        )
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)
    // no next step on a friend until money is on for this user, like a stopped offer
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED) || !offerLive
    const hasFriends = data.friends.length > 0
    const sortedFriends =
        showMoney && !offerStopped ? sortInvitedFriends(data.friends, data.rewards, data.season?.id) : data.friends

    return (
        <PageContainer>
            <PageStack className="@container">
                <NavHeader
                    titleClassName={REWARDS_NAV_TITLE_CLASSES}
                    title={t('peopleInvited')}
                    onPrev={onBack}
                    rightElement={
                        <CircleInfo friends={data.friends} showsRing={friendFacts(showMoney, offerStopped).nextStep} />
                    }
                />
                {!hasFriends ? (
                    <Card className="items-center p-6 text-center">
                        <TitleBlock align="center" title={t('noInvitesTitle')} description={t('noInvitesBody')} />
                    </Card>
                ) : (
                    <div className="flex flex-col gap-6">
                        {showMoney && (
                            <Card
                                className="items-center gap-1 p-6 text-center @max-[15rem]:px-2"
                                data-testid="rewards-earned-from-friends"
                            >
                                <p className="text-heading-xl text-foreground-primary @max-[15rem]:text-heading-m">
                                    {money(earnedFromFriendsUsd(data.rewards))}
                                </p>
                                <p className="text-body-s text-foreground-secondary">{t('earnedFromFriends')}</p>
                            </Card>
                        )}
                        {/* the caption belongs to the circle, so it sits 8px under it */}
                        <div className="flex flex-col gap-2">
                            <Card className="relative overflow-hidden py-4">
                                <CircleGraph
                                    friends={data.friends}
                                    me={me}
                                    showMoney={showMoney}
                                    offerStopped={offerStopped}
                                    onSelect={setFriend}
                                    className="h-64"
                                />
                                <Button
                                    variant="ghost"
                                    href={REWARDS_CIRCLE_PATH}
                                    aria-label={t('circleExpand')}
                                    // after the nav circle classes, so absolute wins over their relative
                                    className={`${NAV_CIRCLE_BUTTON_CLASSES} absolute top-2 right-2`}
                                    data-testid="rewards-circle-expand"
                                >
                                    <Icon name="expand" size={20} />
                                </Button>
                            </Card>
                            <CircleNewest friends={data.friends} />
                        </div>
                        <Section title={t('allFriends', { count: data.friends.length })}>
                            <InvitedFriendsList
                                friends={sortedFriends}
                                rewards={data.rewards}
                                seasonId={data.season?.id}
                                showMoney={showMoney}
                                offerStopped={offerStopped}
                                onSelect={setFriend}
                            />
                        </Section>
                    </div>
                )}
                <Button variant="primary" className="w-full" href="/rewards?invite=true">
                    {t('inviteFriends')}
                </Button>
            </PageStack>
            <FriendSheet
                friend={friend}
                rewards={data.rewards}
                season={data.season}
                showMoney={showMoney}
                offerStopped={offerStopped}
                onClose={() => setFriend(null)}
            />
        </PageContainer>
    )
}
