'use client'

import { useState } from 'react'
import { Card } from '@/components/0_Bruddle/Card'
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
import { CircleLegend } from './CircleLegend'
import { CircleNewest } from './CircleNewest'
import { FriendSheet } from './FriendSheet'
import { InvitedFriendsList } from './InvitedFriendsList'
import { RewardsLoadFailed } from './RewardsLoadFailed'
import {
    earnedFromFriendsUsd,
    friendFacts,
    friendRewardTotals,
    isFriendActive,
    rewardsOfferStopped,
    rewardsShowMoney,
} from './rewardsView'
import { useRewards } from './useRewards'
import { usePanZoom } from './usePanZoom'
import { useRewardsFormat } from './useRewardsFormat'

/**
 * Your circle, the expanded graph from People invited (Konrad's mock, TASK-25297): what the user earned from friends
 * this season, the circle in a card with its legend, and a "N friends · M active" row that opens every friend with their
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
    const [friendId, setFriendId] = useState<string | null>(null)
    const panZoom = usePanZoom()
    const { query, noUser, retry } = useRewards({ refresh: true })
    const { data, isPending, isError } = query

    if (isError || noUser) return <RewardsLoadFailed title={t('yourCircle')} onPrev={onBack} onRetry={retry} />
    if (isPending) return <Loading variant="mascot" />
    // the id, not the friend: a refresh under an open sheet must reach it (a closed account loses its link)
    const friend = data.friends.find((f) => f.id === friendId) ?? null
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)
    // no next step on a friend until money is on for this user, like a stopped offer
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED) || !offerLive
    const seasonEarnedUsd = showMoney && data.season ? earnedFromFriendsUsd(data.rewards, data.season.id) : 0
    const activeCount = data.friends.filter(isFriendActive).length
    const friendsTitle = t('circleFriends', { count: data.friends.length })
    // the legend's faded avatar is a real friend's: a dormant one where there is one
    const sample = data.friends.find((f) => f.status === 'DORMANT') ?? data.friends[0]
    // a row of the list opens the friend sheet in its place, so two sheets never stack
    const openFriend = (selected: InvitedFriend) => {
        setListOpen(false)
        setFriendId(selected.id)
    }

    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={t('yourCircle')} onPrev={onBack} />
                <div className="flex flex-col gap-6">
                    {seasonEarnedUsd > 0 && (
                        <p className="text-body-m-semibold text-foreground-primary" data-testid="rewards-circle-earned">
                            {t('circleEarnedSeason', { amount: money(seasonEarnedUsd) })}
                        </p>
                    )}
                    {/* the caption belongs to the circle, so it sits 8px under its card */}
                    <div className="flex flex-col gap-2">
                        <Card className="gap-4 p-4">
                            {/* the card is as tall as the circle drawn, which sits in its middle. pinch or
                                ctrl + wheel zooms the circle only: the legend and the caption stay outside */}
                            <div
                                {...panZoom.viewport}
                                className="w-full overflow-hidden select-none"
                                data-testid="rewards-circle-zoom"
                            >
                                {/* 24px above and below: half an avatar reaches past the circle's box */}
                                <div style={panZoom.layerStyle} className="flex justify-center py-6">
                                    <CircleGraph
                                        friends={data.friends}
                                        me={me}
                                        showMoney={showMoney}
                                        offerStopped={offerStopped}
                                        onSelect={(selected) => setFriendId(selected.id)}
                                        fit
                                    />
                                </div>
                            </div>
                            {sample && (
                                <CircleLegend
                                    sample={sample}
                                    showsRing={friendFacts(showMoney, offerStopped).nextStep}
                                />
                            )}
                        </Card>
                        <CircleNewest friends={data.friends} />
                    </div>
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
                </div>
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
                onClose={() => setFriendId(null)}
            />
        </PageContainer>
    )
}
