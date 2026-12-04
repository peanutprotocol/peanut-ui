'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Section } from '@/components/0_Bruddle/Section'
import Badge from '@/components/Global/Badges/Badge'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import {
    REFERRAL_V3_IOS_SHOWS_MONEY,
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SEASON_START,
} from '@/constants/referral-v3.consts'
import { useAuth } from '@/context/authContext'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { personFrom } from '@/lib/person/person'
import { getRewards, type InvitedFriend } from '@/services/rewards'
import { useNativePlatform } from '@/utils/native-platform'
import { FriendSheet } from './FriendSheet'
import { RewardsHistorySheet } from './RewardsHistorySheet'
import {
    balanceLine,
    friendFacts,
    friendInReviewUsd,
    friendRowBody,
    friendTrailing,
    rewardsOfferStopped,
    rewardsShowMoney,
    spendableUsd,
} from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

const InviteFriendsModal = dynamic(() => import('@/components/Global/InviteFriendsModal'), { ssr: false })

/** referral v3 rewards: the balance and what is on the way, the season, the friends invited and old earnings */
export function RewardsV3Screen() {
    const t = useAppTranslations('referralRewards')
    const tCommon = useTranslations('common')
    const { money, instant, calendarDay } = useRewardsFormat()
    const { user, isFetchingUser, fetchUser } = useAuth()
    const { isIOSNative } = useNativePlatform()
    const onBack = useSafeBack('/home')
    const [inviteOpen, setInviteOpen] = useState(false)
    const [historyOpen, setHistoryOpen] = useState(false)
    const [friend, setFriend] = useState<InvitedFriend | null>(null)
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)

    const { data, isPending, isError, refetch } = useQuery({
        queryKey: ['rewards', user?.user.userId],
        queryFn: getRewards,
        enabled: !!user?.user.userId,
    })

    // with no user the query never runs; once auth settles that is a failed load, not a reason to wait
    const noUser = !user?.user.userId && !isFetchingUser
    if (isError || noUser) {
        return (
            <PageContainer>
                <PageStack>
                    <NavHeader title={t('title')} onPrev={onBack} />
                    <EmptyState
                        icon="alert"
                        iconColor="red"
                        title={t('loadFailed')}
                        cta={
                            <Button
                                variant="primary"
                                className="w-full"
                                onClick={() => (noUser ? fetchUser() : refetch())}
                            >
                                {tCommon('tryAgain')}
                            </Button>
                        }
                    />
                </PageStack>
            </PageContainer>
        )
    }
    if (isPending) return <Loading variant="mascot" />

    const line = balanceLine(data.balance)
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED)
    const facts = friendFacts(showMoney, offerStopped)

    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={t('title')} onPrev={onBack} />
                <div className="flex flex-col gap-6">
                    <Card className="flex flex-col items-center gap-4 p-6 text-center" data-testid="rewards-balance">
                        {showMoney && (
                            <div className="flex flex-col items-center gap-1">
                                <p className="text-body-s text-foreground-secondary">{t('youHave')}</p>
                                <p className="text-heading-xl text-foreground-primary">
                                    {money(spendableUsd(data.balance.availableUsd))}
                                </p>
                                <p className="text-body-s text-foreground-secondary">{t('toSpend')}</p>
                                {line.length > 0 && (
                                    <p className="text-body-s text-foreground-secondary">
                                        {line
                                            .map((part) =>
                                                part.key === 'expires'
                                                    ? t(part.key, {
                                                          amount: money(part.amountUsd),
                                                          day: instant(part.at),
                                                      })
                                                    : t(part.key, { amount: money(part.amountUsd) })
                                            )
                                            .join(' ')}
                                    </p>
                                )}
                                <p className="text-body-s text-foreground-secondary">{t('afterReview')}</p>
                            </div>
                        )}
                        <Button variant="primary" className="w-full" onClick={() => setInviteOpen(true)}>
                            {t('inviteFriends')}
                        </Button>
                    </Card>

                    {/* amount-free: what a step pays differs per market, so amounts come only from each friend's next step */}
                    {data.season && !offerStopped && (
                        <ListItem
                            data-testid="rewards-season"
                            leading={<IconBubble {...CONCEPT_ICONS.rewards} size="s" />}
                            title={t('seasonTitle', { name: data.season.name })}
                            body={t('seasonBody', { day: calendarDay(data.season.endDate) })}
                            bodyWrap
                        />
                    )}

                    <Section title={t('peopleInvited')}>
                        {data.friends.length === 0 ? (
                            <EmptyState concept="friends" title={t('noInvitesTitle')} />
                        ) : (
                            <ListGroup data-testid="rewards-friends">
                                {data.friends.map((invited) => {
                                    const body = friendRowBody(invited, facts.nextStep)
                                    return (
                                        <ListItem
                                            key={invited.id}
                                            data-testid={`rewards-friend-${invited.handle}`}
                                            leading={
                                                <UserAvatar
                                                    person={personFrom({
                                                        userId: invited.id,
                                                        username: invited.handle,
                                                        avatarKey: invited.avatarKey,
                                                    })}
                                                    size="s"
                                                    decorative
                                                />
                                            }
                                            title={invited.handle}
                                            truncate
                                            body={[
                                                t(body.statusKey),
                                                body.nextStep &&
                                                    t('nextStep', {
                                                        spend: money(body.nextStep.spendUsd),
                                                        reward: money(body.nextStep.inviterRewardUsd),
                                                    }),
                                            ]
                                                .filter(Boolean)
                                                .join(' · ')}
                                            trailing={
                                                friendTrailing(invited) === 'underReview' ? (
                                                    <Badge status="processing" customText={t('underReview')} />
                                                ) : (
                                                    facts.earned && (
                                                        <div className="flex flex-col items-end">
                                                            <span className="text-body-m-semibold">
                                                                {money(invited.earnedUsd)}
                                                            </span>
                                                            <span className="text-body-xs text-foreground-secondary">
                                                                {t('earned')}
                                                            </span>
                                                        </div>
                                                    )
                                                )
                                            }
                                            onClick={() => setFriend(invited)}
                                        />
                                    )
                                })}
                            </ListGroup>
                        )}
                        {showMoney && data.legacyEarnedUsd > 0 && (
                            <p className="text-body-s text-foreground-secondary">
                                {t('legacyEarned', {
                                    day: calendarDay(REFERRAL_V3_SEASON_START),
                                    amount: money(data.legacyEarnedUsd),
                                })}
                            </p>
                        )}
                    </Section>

                    {showMoney && data.rewards.length > 0 && (
                        <ListItem
                            title={t('history')}
                            chevron
                            onClick={() => setHistoryOpen(true)}
                            data-testid="rewards-history"
                        />
                    )}
                </div>
            </PageStack>

            <FriendSheet
                friend={friend}
                inReviewUsd={friend ? friendInReviewUsd(friend.id, data.rewards) : 0}
                showMoney={showMoney}
                offerStopped={offerStopped}
                onClose={() => setFriend(null)}
            />
            {showMoney && (
                <RewardsHistorySheet
                    rewards={data.rewards}
                    friends={data.friends}
                    open={historyOpen}
                    onClose={() => setHistoryOpen(false)}
                />
            )}
            {inviteOpen && (
                <InviteFriendsModal
                    visible={inviteOpen}
                    onClose={() => setInviteOpen(false)}
                    username={user?.user.username ?? ''}
                    source="rewards_page"
                />
            )}
        </PageContainer>
    )
}
