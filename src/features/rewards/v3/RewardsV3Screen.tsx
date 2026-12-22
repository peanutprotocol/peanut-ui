'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Section } from '@/components/0_Bruddle/Section'
import Loading from '@/components/Global/Loading'
import { Icon } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import { REFERRAL_V3_IOS_SHOWS_MONEY, REFERRAL_V3_OFFER_STOPPED } from '@/constants/referral-v3.consts'
import { useAuth } from '@/context/authContext'
import { useModalsContextOptional } from '@/context/ModalsContext'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import { useNativePlatform } from '@/utils/native-platform'
import { referralOfferValues, sharerSeesReferralOffer } from '@/utils/referral-offer.utils'
import { useReferralOfferForMe } from '@/hooks/useReferralOfferForMe'
import { useChristmasThemeActive } from '@/features/seasonal/useChristmasThemeActive'
import { SeatedSantaEdge } from '@/features/seasonal/SeatedSantaEdge'
import { twMerge } from '@/utils/tw'
import { FriendOfferProgressCard } from './FriendOfferProgressCard'
import { FriendSheet } from './FriendSheet'
import { InvitedFriendsList } from './InvitedFriendsList'
import { LastSeasonSheet } from './LastSeasonSheet'
import { RewardNotApprovedSheet } from './RewardNotApprovedSheet'
import { RewardsLoadFailed } from './RewardsLoadFailed'
import { RewardsHistorySheet } from './RewardsHistorySheet'
import { RewardsHowItWorksSheet } from './RewardsHowItWorksSheet'
import { RewardsOfferCard } from './RewardsOfferCard'
import { RewardsSeasonRow } from './RewardsSeasonRow'
import { RewardsSeasonSheet } from './RewardsSeasonSheet'
import {
    balanceExpiry,
    earnedLastSeasonRow,
    previewInvitedFriends,
    REWARDS_FRIENDS_PREVIEW,
    rewardHistoryRows,
    rewardsEmpty,
    rewardsOfferStopped,
    rewardsShowMoney,
    rewardsSpendUsd,
    sortInvitedFriends,
    type RewardHistoryRow,
} from './rewardsView'
import { useRewards } from './useRewards'
import { useRewardsFormat } from './useRewardsFormat'

const InviteFriendsModal = dynamic(() => import('@/components/Global/InviteFriendsModal'), { ssr: false })

/**
 * referral v3 rewards: the balance card (what is left to spend), the "Earned so far" row that opens the history,
 * the season row, and the first friends invited with each one's next step (the circle and every friend are behind
 * the People invited header). a user with nobody invited and nothing earned sees the offer card instead, where the offer runs
 */
export function RewardsV3Screen() {
    const t = useReferralOfferTranslations('referralRewards')
    const offerLive = useReferralOfferForMe()
    const { money, lastUsableDay } = useRewardsFormat()
    const modals = useModalsContextOptional()
    const { triggerHaptic } = useAppHaptic()
    const { user } = useAuth()
    const { isIOSNative } = useNativePlatform()
    const christmasActive = useChristmasThemeActive()
    const onBack = useSafeBack('/home')
    const [inviteOpen, setInviteOpen] = useState(false)
    const [historyOpen, setHistoryOpen] = useState(false)
    const [friendId, setFriendId] = useState<string | null>(null)
    const [howItWorksOpen, setHowItWorksOpen] = useState(false)
    const [seasonOpen, setSeasonOpen] = useState(false)
    const [notApproved, setNotApproved] = useState<{ refusedUsd: number; keptUsd: number } | null>(null)
    const [lastSeasonOpen, setLastSeasonOpen] = useState(false)
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)

    const { query, noUser, retry } = useRewards({ refresh: true })
    const { data, isPending, isError } = query

    if (isError || noUser) return <RewardsLoadFailed title={t('title')} onPrev={onBack} onRetry={retry} />
    if (isPending) return <Loading variant="mascot" />

    // the id, not the friend: a refresh under an open sheet must reach it (a closed account loses its link)
    const friend = data.friends.find((f) => f.id === friendId) ?? null
    const expiry = balanceExpiry(data.balance)
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED)
    const rows = rewardHistoryRows(data.rewards, data.friends, data.paybacks)
    const lastSeason = earnedLastSeasonRow(data)
    const empty = rewardsEmpty(data)
    const spendUsd = rewardsSpendUsd(data)
    // before the user's cutover the history has no rows, so the earned row takes no tap and shows no chevron.
    // a moved balance is no row of its own but it is in "Earned last season", so any reward opens the history
    const openHistory = data.rewards.length > 0 || data.paybacks.length > 0 ? () => setHistoryOpen(true) : undefined
    // a friend row names a next step only while money is on for this user, like a stopped offer otherwise
    const noSteps = offerStopped || !offerLive
    const offer = referralOfferValues()
    // the empty card shows the offer only where it runs: the sharer's own market, as the share text decides
    const showsOffer = showMoney && !offerStopped && sharerSeesReferralOffer(user?.residence, offerLive)
    const offerCard = empty && showsOffer ? data.season : null
    const showEarnedRow =
        !empty &&
        showMoney &&
        (data.earnedSoFarUsd > 0 || data.balance.lockedUsd > 0 || data.balance.inReviewUsd > 0 || !!openHistory)
    const sortedFriends =
        showMoney && !noSteps ? sortInvitedFriends(data.friends, data.rewards, data.season?.id) : data.friends
    const previewFriends =
        showMoney && !noSteps ? previewInvitedFriends(sortedFriends) : sortedFriends.slice(0, REWARDS_FRIENDS_PREVIEW)
    const myFriendOffer = showMoney && !offerStopped ? (data.myFriendOffer ?? null) : null
    // the season sheet is all money, so ios gets the row without it
    const seasonRow = (
        <RewardsSeasonRow
            season={data.season}
            offerStopped={offerStopped}
            onOpen={showMoney ? () => setSeasonOpen(true) : undefined}
        />
    )
    // one sheet at a time: a history row closes the history sheet before its explainer opens
    const explain = (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => {
        setHistoryOpen(false)
        if (explainer === 'howItWorks') setHowItWorksOpen(true)
        else setNotApproved({ refusedUsd: row.refusedUsd, keptUsd: row.keptUsd })
    }
    const openLastSeason = () => {
        setHistoryOpen(false)
        setLastSeasonOpen(true)
    }

    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={t('title')} onPrev={onBack} />
                <div className="flex flex-col gap-6">
                    {offerCard ? (
                        <div className="flex flex-col gap-4">
                            <RewardsOfferCard
                                offer={{
                                    ...offer,
                                    inviterReward: offerCard.steps[0]?.inviterRewardUsd ?? offer.inviterReward,
                                }}
                                seasonName={offerCard.name}
                                inviter={user?.invitedBy ?? null}
                                me={personFrom(user?.user)}
                                onInvite={() => setInviteOpen(true)}
                            />
                            {myFriendOffer && <FriendOfferProgressCard offer={myFriendOffer} />}
                            {seasonRow}
                            <LinkButton
                                className="self-center"
                                onClick={() => setHowItWorksOpen(true)}
                                data-testid="rewards-how-it-works-link"
                            >
                                {t('howTitle')}
                            </LinkButton>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-4">
                            {myFriendOffer && <FriendOfferProgressCard offer={myFriendOffer} />}
                            {/* only seat santa on the balance card when it is the top card; below FriendOfferProgressCard the overhang would open a 128px gap */}
                            <SeatedSantaEdge enabled={christmasActive && !myFriendOffer}>
                                <Card
                                    className={twMerge(
                                        'flex flex-col items-center gap-4 p-6 text-center',
                                        // extra top padding keeps santa's dangling feet clear of the balance amount;
                                        // the short-screen santa is smaller, so its feet need less
                                        christmasActive &&
                                            !myFriendOffer &&
                                            'pt-16 [@media_screen_and_(max-height:740px)]:pt-10'
                                    )}
                                    data-testid="rewards-balance"
                                >
                                    {empty ? (
                                        <div className="flex flex-col items-center gap-1" data-testid="rewards-offer">
                                            <p className="text-heading-s text-foreground-primary">
                                                {t('offerNoneHeading')}
                                            </p>
                                            <p className="text-body-s text-foreground-secondary">{t('offerNone')}</p>
                                        </div>
                                    ) : (
                                        showMoney && (
                                            <div className="flex flex-col items-center gap-1">
                                                {/* the amount leads, the text goes under it (Konrad's review, 8 Dec) */}
                                                <p className="text-heading-xl text-foreground-primary">
                                                    {money(spendUsd)}
                                                </p>
                                                <p className="text-body-s text-foreground-secondary">{t('toSpend')}</p>
                                                {expiry && (
                                                    <p
                                                        className="text-body-s text-foreground-secondary"
                                                        data-testid="rewards-expiry"
                                                    >
                                                        {/* one message, since the reader sees one of the two lines */}
                                                        {t('expires', {
                                                            part: expiry.amountUsd === spendUsd ? 'all' : 'some',
                                                            amount: money(expiry.amountUsd),
                                                            day: lastUsableDay(expiry.at),
                                                        })}
                                                    </p>
                                                )}
                                            </div>
                                        )
                                    )}
                                    <Button variant="primary" className="w-full" onClick={() => setInviteOpen(true)}>
                                        {t('inviteFriends')}
                                    </Button>
                                    {/* a user with a balance had no way to the explainer. its sheet is all money */}
                                    {!empty && showMoney && (
                                        <LinkButton
                                            className="mt-2"
                                            onClick={() => setHowItWorksOpen(true)}
                                            data-testid="rewards-how-it-works-link"
                                        >
                                            {t('howTitle')}
                                        </LinkButton>
                                    )}
                                </Card>
                            </SeatedSantaEdge>
                            {/* everything peanut ever paid the user; its tap opens the history (decision D2) */}
                            {showEarnedRow && (
                                <ListItem
                                    data-testid="rewards-earned"
                                    leading={<IconBubble {...CONCEPT_ICONS.rewards} size="s" />}
                                    title={t('earnedSoFar')}
                                    trailing={
                                        <span className="text-body-m-semibold">{money(data.earnedSoFarUsd)}</span>
                                    }
                                    chevron={!!openHistory}
                                    onClick={openHistory}
                                />
                            )}
                            {/* the empty card without the offer stays alone, as before the review */}
                            {!empty && seasonRow}
                        </div>
                    )}

                    {data.friends.length > 0 && (
                        <Section>
                            {/* the home activity header (HomeHistory): the whole line opens every friend. the line
                                is 40px tall, so a pseudo-element adds 2px above and below: a 44px touch target
                                (design.md laws #3) that looks the same */}
                            <Link
                                href="/rewards/friends"
                                className="relative flex items-center justify-between after:absolute after:inset-x-0 after:-inset-y-0.5"
                                onClick={() => triggerHaptic()}
                                data-testid="rewards-friends-header"
                            >
                                <h2 className="text-heading-card text-foreground-primary">{t('peopleInvited')}</h2>
                                <span className="flex size-10 items-center justify-center">
                                    <Icon name="chevron-right" size={20} className="text-foreground-primary" />
                                </span>
                            </Link>
                            <InvitedFriendsList
                                friends={previewFriends}
                                rewards={data.rewards}
                                seasonId={data.season?.id}
                                showMoney={showMoney}
                                offerStopped={noSteps}
                                onSelect={(selected) => setFriendId(selected.id)}
                            />
                        </Section>
                    )}
                </div>
            </PageStack>

            <FriendSheet
                friend={friend}
                rewards={data.rewards}
                season={data.season}
                showMoney={showMoney}
                offerStopped={noSteps}
                onClose={() => setFriendId(null)}
            />
            {showMoney && (
                <>
                    <RewardsHistorySheet
                        rows={rows}
                        earnedLastSeason={lastSeason}
                        open={historyOpen}
                        onClose={() => setHistoryOpen(false)}
                        onExplain={explain}
                        onOpenLastSeason={openLastSeason}
                    />
                    <LastSeasonSheet
                        row={lastSeasonOpen ? lastSeason : null}
                        onClose={() => setLastSeasonOpen(false)}
                    />
                    <RewardsHowItWorksSheet open={howItWorksOpen} onClose={() => setHowItWorksOpen(false)} />
                    {data.season && (
                        <RewardsSeasonSheet
                            season={data.season}
                            open={seasonOpen}
                            onClose={() => setSeasonOpen(false)}
                        />
                    )}
                    <RewardNotApprovedSheet
                        amountUsd={notApproved?.refusedUsd ?? null}
                        keptUsd={notApproved?.keptUsd ?? 0}
                        onClose={() => setNotApproved(null)}
                        onContactSupport={() => {
                            setNotApproved(null)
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
