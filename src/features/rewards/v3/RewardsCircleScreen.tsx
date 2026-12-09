'use client'

import { useState } from 'react'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import { REFERRAL_V3_IOS_SHOWS_MONEY, REFERRAL_V3_OFFER_STOPPED } from '@/constants/referral-v3.consts'
import { useReferralOfferForMe } from '@/hooks/useReferralOfferForMe'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { useSelfPerson } from '@/lib/person/useSelfPerson'
import type { InvitedFriend } from '@/services/rewards'
import { useNativePlatform } from '@/utils/native-platform'
import { CircleGraph } from './CircleGraph'
import { CircleNewest } from './CircleNewest'
import { FriendSheet } from './FriendSheet'
import { InvitedFriendsList } from './InvitedFriendsList'
import { RewardsLoadFailed } from './RewardsLoadFailed'
import { earnedFromFriendsUsd, friendRewardTotals, rewardsOfferStopped, rewardsShowMoney } from './rewardsView'
import { useRewards } from './useRewards'
import { useRewardsFormat } from './useRewardsFormat'

/**
 * Your circle, the expanded graph from People invited (Konrad's mock, TASK-25297): what the user earned from friends
 * this season, the circle between two rules, and a "N friends · M active" row that opens every friend with their
 * activity. the api has no last-active time yet, so a row says "Active", not "Active · 6 days ago"
 */
export function RewardsCircleScreen() {
    const t = useReferralOfferTranslations('referralRewards')
    const { money } = useRewardsFormat()
    const { isIOSNative } = useNativePlatform()
    const offerLive = useReferralOfferForMe()
    const me = useSelfPerson()
    const onBack = useSafeBack('/rewards/friends')
    const [listOpen, setListOpen] = useState(false)
    const [friend, setFriend] = useState<InvitedFriend | null>(null)
    const { query, noUser, retry } = useRewards()
    const { data, isPending, isError } = query

    if (isError || noUser) return <RewardsLoadFailed title={t('yourCircle')} onPrev={onBack} onRetry={retry} />
    if (isPending) return <Loading variant="mascot" />
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)
    // no next step on a friend until money is on for this user, like a stopped offer
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED) || !offerLive
    const seasonEarnedUsd = showMoney && data.season ? earnedFromFriendsUsd(data.rewards, data.season.id) : 0
    const activeCount = data.friends.filter((f) => f.status === 'ACTIVE').length
    const friendsTitle = t('circleFriends', { count: data.friends.length })
    // a row of the list opens the friend sheet in its place, so two sheets never stack
    const openFriend = (selected: InvitedFriend) => {
        setListOpen(false)
        setFriend(selected)
    }

    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={t('yourCircle')} onPrev={onBack} />
                {seasonEarnedUsd > 0 && (
                    <p className="text-body-m-semibold text-foreground-primary" data-testid="rewards-circle-earned">
                        {t('circleEarnedSeason', { amount: money(seasonEarnedUsd) })}
                    </p>
                )}
                {/* the circle runs edge to edge between two rules, as in the mock */}
                <div className="-mx-4 border-y border-border-subtle px-4 py-6">
                    <CircleGraph
                        friends={data.friends}
                        me={me}
                        showMoney={showMoney}
                        offerStopped={offerStopped}
                        onSelect={setFriend}
                        className="w-full"
                    />
                </div>
                <CircleNewest friends={data.friends} />
                {data.friends.length > 0 && (
                    <ListItem
                        title={friendsTitle}
                        trailing={
                            <span className="flex items-center gap-2 text-body-s text-foreground-secondary">
                                <span aria-hidden className="size-2 rounded-full bg-background-icon-bubble-green" />
                                {t('circleActive', { count: activeCount })}
                            </span>
                        }
                        chevron
                        onClick={() => setListOpen(true)}
                        data-testid="rewards-circle-friends"
                    />
                )}
            </PageStack>
            <Drawer open={listOpen} onOpenChange={setListOpen}>
                <DrawerContent accessibleTitle={friendsTitle} className="py-4">
                    <div className="flex flex-col gap-4" data-testid="rewards-circle-list">
                        <h2 className="text-heading-card text-foreground-primary">{friendsTitle}</h2>
                        <InvitedFriendsList
                            friends={data.friends}
                            showMoney={showMoney}
                            offerStopped={offerStopped}
                            statusLine
                            onSelect={openFriend}
                        />
                    </div>
                </DrawerContent>
            </Drawer>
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
