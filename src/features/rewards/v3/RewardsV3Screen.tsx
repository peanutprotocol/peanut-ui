'use client'

import { useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { useQuery } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Section } from '@/components/0_Bruddle/Section'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import {
    REFERRAL_V3_IOS_SHOWS_MONEY,
    REFERRAL_V3_OFFER_STOPPED,
    REFERRAL_V3_SEASON_START,
} from '@/constants/referral-v3.consts'
import { useAuth } from '@/context/authContext'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { personFrom } from '@/lib/person/person'
import { getRewards, type InvitedFriend } from '@/services/rewards'
import { useNativePlatform } from '@/utils/native-platform'
import { referralOfferValues, sharerSeesReferralOffer } from '@/utils/referral-offer.utils'
import { FriendSheet } from './FriendSheet'
import { RewardHistoryItem } from './RewardHistoryItem'
import { RewardNotApprovedSheet } from './RewardNotApprovedSheet'
import { RewardsHistorySheet } from './RewardsHistorySheet'
import { RewardsHowItWorksSheet } from './RewardsHowItWorksSheet'
import {
    balanceExpiry,
    circleGraph,
    circleHiddenFriends,
    friendRewardTotals,
    friendStatusKey,
    REWARDS_HISTORY_PREVIEW,
    rewardHistoryRows,
    rewardsEmpty,
    rewardsOfferStopped,
    rewardsShowMoney,
    spendableUsd,
    type RewardHistoryRow,
} from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

const InviteFriendsModal = dynamic(() => import('@/components/Global/InviteFriendsModal'), { ssr: false })
const InvitesGraph = dynamic(() => import('@/components/Global/InvitesGraph'), { ssr: false })

/** referral v3 rewards: the balance card, the latest rewards (money only) and the friends invited (people only) */
export function RewardsV3Screen() {
    const t = useAppTranslations('referralRewards')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const { money, instant, calendarDay } = useRewardsFormat()
    const modals = useModalsContextOptional()
    const { user, isFetchingUser, fetchUser } = useAuth()
    const { isIOSNative } = useNativePlatform()
    const onBack = useSafeBack('/home')
    const [inviteOpen, setInviteOpen] = useState(false)
    const [historyOpen, setHistoryOpen] = useState(false)
    const [friend, setFriend] = useState<InvitedFriend | null>(null)
    const [howItWorksOpen, setHowItWorksOpen] = useState(false)
    const [notApprovedUsd, setNotApprovedUsd] = useState<number | null>(null)
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)

    const { data, isPending, isError, refetch } = useQuery({
        queryKey: ['rewards', user?.user.userId],
        queryFn: getRewards,
        enabled: !!user?.user.userId,
    })
    // one graph per response: a new object would restart the force layout whenever a sheet opens or closes
    const { circle, circleHidden } = useMemo(
        () => ({
            circle: data ? circleGraph(data.friends) : null,
            circleHidden: data ? circleHiddenFriends(data.friends) : 0,
        }),
        [data]
    )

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

    const expiry = balanceExpiry(data.balance)
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED)
    const rows = rewardHistoryRows(data.rewards, data.friends)
    const empty = rewardsEmpty(data)
    const offer = referralOfferValues(locale)
    // the empty card names the offer only where it runs: the sharer's own market, as the share text decides
    const showsOffer = showMoney && !offerStopped && sharerSeesReferralOffer(user?.residence)
    const legacyLine = showMoney && data.legacyEarnedUsd > 0
    // one sheet at a time: a history row closes the history sheet before its explainer opens
    const explain = (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => {
        setHistoryOpen(false)
        if (explainer === 'howItWorks') setHowItWorksOpen(true)
        else setNotApprovedUsd(row.amountUsd)
    }

    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={t('title')} onPrev={onBack} />
                <div className="flex flex-col gap-6">
                    <Card className="flex flex-col items-center gap-4 p-6 text-center" data-testid="rewards-balance">
                        {empty ? (
                            <div className="flex flex-col items-center gap-1" data-testid="rewards-offer">
                                {showsOffer ? (
                                    <>
                                        <p className="text-heading-s text-foreground-primary">
                                            {t('offerHeadline', { amount: money(offer.inviterReward) })}
                                        </p>
                                        <p className="text-body-s text-foreground-secondary">
                                            {t('offerFriend', { amount: money(offer.reward) })}
                                        </p>
                                    </>
                                ) : (
                                    <p className="text-body-s text-foreground-secondary">{t('offerNone')}</p>
                                )}
                            </div>
                        ) : (
                            showMoney && (
                                <div className="flex flex-col items-center gap-1">
                                    <p className="text-body-s text-foreground-secondary">{t('youHave')}</p>
                                    <p className="text-heading-xl text-foreground-primary">
                                        {money(spendableUsd(data.balance.availableUsd))}
                                    </p>
                                    <p className="text-body-s text-foreground-secondary">{t('toSpend')}</p>
                                    {expiry && (
                                        <p
                                            className="text-body-s text-foreground-secondary"
                                            data-testid="rewards-expiry"
                                        >
                                            {t('expires', { amount: money(expiry.amountUsd), day: instant(expiry.at) })}
                                        </p>
                                    )}
                                </div>
                            )
                        )}
                        <Button variant="primary" className="w-full" onClick={() => setInviteOpen(true)}>
                            {t('inviteFriends')}
                        </Button>
                        {/* amount-free: what a step pays differs per market, so amounts come only from each friend's next step. the empty card shows only the offer (kush, 6 dec) */}
                        {data.season && !offerStopped && !empty && (
                            <p className="text-body-s text-foreground-secondary" data-testid="rewards-season">
                                {t('seasonLine', { name: data.season.name, day: calendarDay(data.season.endDate) })}
                            </p>
                        )}
                    </Card>

                    {showMoney && rows.length > 0 && (
                        <Section
                            title={t('history')}
                            trailing={
                                <LinkButton onClick={() => setHistoryOpen(true)} data-testid="rewards-history">
                                    {t('seeAll')}
                                </LinkButton>
                            }
                        >
                            <ListGroup data-testid="rewards-history-preview">
                                {rows.slice(0, REWARDS_HISTORY_PREVIEW).map((row) => (
                                    <RewardHistoryItem
                                        key={row.id}
                                        row={row}
                                        onExplain={explain}
                                        data-testid={`rewards-history-row-${row.id}`}
                                    />
                                ))}
                            </ListGroup>
                        </Section>
                    )}

                    {(data.friends.length > 0 || legacyLine) && (
                        <Section title={t('peopleInvited')}>
                            {/* the list below holds the same friends for keyboard and screen reader users */}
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
                                        onNodeClick={(node) =>
                                            setFriend(data.friends.find((f) => f.id === node.id) ?? null)
                                        }
                                    />
                                </Card>
                            )}
                            {circleHidden > 0 && (
                                <p className="text-body-s text-foreground-secondary" data-testid="rewards-circle-more">
                                    {t('circleMore', { count: circleHidden })}
                                </p>
                            )}
                            {data.friends.length > 0 && (
                                <ListGroup data-testid="rewards-friends">
                                    {data.friends.map((invited) => (
                                        <ListItem
                                            key={invited.id}
                                            data-testid={`rewards-friend-${invited.handle}`}
                                            leading={
                                                <UserAvatar
                                                    person={personFrom({
                                                        username: invited.handle,
                                                        avatarKey: invited.avatarKey,
                                                    })}
                                                    size="s"
                                                    decorative
                                                />
                                            }
                                            title={invited.handle}
                                            truncate
                                            body={t(friendStatusKey(invited.status))}
                                            chevron
                                            onClick={() => setFriend(invited)}
                                        />
                                    ))}
                                </ListGroup>
                            )}
                            {legacyLine && (
                                <p
                                    className="text-body-s text-foreground-secondary"
                                    data-testid="rewards-legacy-earned"
                                >
                                    {t('legacyEarned', {
                                        day: calendarDay(REFERRAL_V3_SEASON_START),
                                        amount: money(data.legacyEarnedUsd),
                                    })}
                                </p>
                            )}
                        </Section>
                    )}
                </div>
            </PageStack>

            <FriendSheet
                friend={friend}
                totals={friend ? friendRewardTotals(friend.id, data.rewards) : null}
                showMoney={showMoney}
                offerStopped={offerStopped}
                onClose={() => setFriend(null)}
            />
            {showMoney && (
                <>
                    <RewardsHistorySheet
                        rows={rows}
                        open={historyOpen}
                        onClose={() => setHistoryOpen(false)}
                        onExplain={explain}
                    />
                    <RewardsHowItWorksSheet open={howItWorksOpen} onClose={() => setHowItWorksOpen(false)} />
                    <RewardNotApprovedSheet
                        amountUsd={notApprovedUsd}
                        onClose={() => setNotApprovedUsd(null)}
                        onContactSupport={() => {
                            setNotApprovedUsd(null)
                            modals?.openSupportWithMessage('')
                        }}
                    />
                </>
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
