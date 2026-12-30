'use client'

import { useState } from 'react'
import { parseAsBoolean, useQueryState } from 'nuqs'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Section } from '@/components/0_Bruddle/Section'
import { Icon } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import { REFERRAL_V3_IOS_SHOWS_MONEY, REFERRAL_V3_OFFER_STOPPED } from '@/constants/referral-v3.consts'
import { useAuth } from '@/context/authContext'
import { useModalsContextOptional } from '@/context/ModalsContext'
import FriendOfferCard from '@/features/attention/surfaces/zone/FriendOfferCard'
import { useKillSwitchesAnswered } from '@/features/kill-switches/useKillSwitches'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'
import { useNativePlatform } from '@/utils/native-platform'
import { referralOfferValues, sharerCountryAllowsOffer, sharerSeesReferralOffer } from '@/utils/referral-offer.utils'
import { twMerge } from '@/utils/tw'
import { useReferralOfferForMe } from '@/hooks/useReferralOfferForMe'
import { FriendSheet } from './FriendSheet'
import { InvitedFriendsList } from './InvitedFriendsList'
import { LastSeasonSheet } from './LastSeasonSheet'
import { RewardNotApprovedSheet } from './RewardNotApprovedSheet'
import { REWARDS_NAV_TITLE_CLASSES, RewardsInfoButton } from './RewardsInfoButton'
import { RewardsLoadFailed } from './RewardsLoadFailed'
import { RewardsHistorySheet } from './RewardsHistorySheet'
import { RewardsHowItWorksSheet } from './RewardsHowItWorksSheet'
import { RewardsOfferCard } from './RewardsOfferCard'
import { RewardsSeasonRow } from './RewardsSeasonRow'
import { RewardsSeasonSheet } from './RewardsSeasonSheet'
import { RewardsSkeleton } from './RewardsSkeleton'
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

// A link without an offer starts in the plain share modal. Once the link has shown an offer,
// a campaign refresh can withdraw it, but only a deliberate tap can open the share modal.
function RewardsInvite({
    active,
    requested,
    offer,
    username,
    onClose,
}: {
    active: boolean
    requested: boolean
    offer: ReturnType<typeof referralOfferValues> | null
    username: string
    onClose: () => void
}) {
    const [startedWithOffer, setStartedWithOffer] = useState<boolean | null>(null)
    const initialOffer = active ? (startedWithOffer ?? !!offer) : null
    if (initialOffer !== startedWithOffer) setStartedWithOffer(initialOffer)
    const visible = requested || (initialOffer === false && !offer)

    // Let the dialog finish closing. Each new open needs a fresh mount to count its impression.
    const [modal, setModal] = useState({ visible: false, opens: 0 })
    if (visible !== modal.visible) setModal({ visible, opens: modal.opens + (visible ? 1 : 0) })
    if (!modal.opens) return null
    return (
        <InviteFriendsModal
            key={modal.opens}
            visible={visible}
            onClose={onClose}
            username={username}
            source="rewards_page"
            inviteOffer={offer}
        />
    )
}

/**
 * referral v3 rewards: the balance card (what is left to spend), the "Earned so far" row that opens the history,
 * the season row, and the first friends invited with each one's next step (the circle and every friend are behind
 * the People invited header). a user with nobody invited and nothing earned sees the offer card instead, where the offer runs
 */
export function RewardsV3Screen() {
    const t = useReferralOfferTranslations('referralRewards')
    const offerLive = useReferralOfferForMe()
    const switchesAnswered = useKillSwitchesAnswered()
    const { money, lastUsableDay } = useRewardsFormat()
    const modals = useModalsContextOptional()
    const { triggerHaptic } = useAppHaptic()
    const { user } = useAuth()
    const { isIOSNative } = useNativePlatform()
    const onBack = useSafeBack('/home')
    const [inviteView, setInviteView] = useQueryState('invite', parseAsBoolean.withDefault(false))
    const closeInvite = useSafeBack('/rewards', { replace: true })
    const [inviteOpen, setInviteOpen] = useState(false)
    const [historyOpen, setHistoryOpen] = useState(false)
    const [friend, setFriend] = useState<InvitedFriend | null>(null)
    const [howItWorksOpen, setHowItWorksOpen] = useState(false)
    const [seasonOpen, setSeasonOpen] = useState(false)
    const [notApproved, setNotApproved] = useState<{ refusedUsd: number; keptUsd: number } | null>(null)
    const [lastSeasonOpen, setLastSeasonOpen] = useState(false)
    const showMoney = rewardsShowMoney(isIOSNative, REFERRAL_V3_IOS_SHOWS_MONEY)

    const { query, noUser, retry } = useRewards({ refresh: true })
    const { data, isPending, isError } = query

    if (isError || noUser) return <RewardsLoadFailed title={t('title')} onPrev={onBack} onRetry={retry} />
    if (isPending) return <RewardsSkeleton title={t('title')} onPrev={onBack} />

    const expiry = balanceExpiry(data.balance)
    const offerStopped = rewardsOfferStopped(data.offerStopped, REFERRAL_V3_OFFER_STOPPED)
    const rows = rewardHistoryRows(data.rewards, data.friends, data.paybacks)
    const lastSeason = earnedLastSeasonRow(data)
    const empty = rewardsEmpty(data)
    const spendUsd = rewardsSpendUsd(data)
    // a friend row names a next step only while money is on for this user, like a stopped offer otherwise
    const noSteps = offerStopped || !offerLive
    const configured = referralOfferValues()
    // the empty card shows the offer only where it runs: the sharer's own market, as the share text decides
    const showsOffer = showMoney && !offerStopped && sharerSeesReferralOffer(user?.residence, offerLive)
    const firstStep = data.season?.steps[0]
    // Show both sides together only when the two rewards share a target. Fail closed if the API changes.
    const offer =
        showsOffer && firstStep?.spendUsd === configured.spend
            ? { ...configured, inviterReward: firstStep.inviterRewardUsd }
            : null
    const canInviteForReward = !!offer
    const inviting = inviteView && canInviteForReward
    // A cold link can load rewards before the switch. Mounting the plain modal now would also log a false impression.
    const eligibleCountry = sharerCountryAllowsOffer(user?.residence)
    const awaitingOffer =
        !switchesAnswered && !offerLive && !offerStopped && showMoney && eligibleCountry && !!firstStep
    const showOfferCard = canInviteForReward && (empty || inviting)
    const invite = () => {
        setSeasonOpen(false)
        if (canInviteForReward && !showOfferCard) void setInviteView(true, { history: 'push' })
        else setInviteOpen(true)
    }
    const season = !noSteps && eligibleCountry ? data.season : null
    // If the user chooses another sheet while the invite link is waiting, a late switch response must
    // neither open a share modal behind that sheet nor change the screen underneath it.
    const openDetails = (open: () => void) => {
        if (inviteView && awaitingOffer) void setInviteView(null, { history: 'replace' })
        open()
    }
    const openHistory =
        data.rewards.length > 0 || data.paybacks.length > 0 ? () => openDetails(() => setHistoryOpen(true)) : undefined
    const showEarnedRow =
        !empty &&
        showMoney &&
        (data.earnedSoFarUsd > 0 || data.balance.lockedUsd > 0 || data.balance.inReviewUsd > 0 || !!openHistory)
    const sortedFriends =
        showMoney && !noSteps ? sortInvitedFriends(data.friends, data.rewards, data.season?.id) : data.friends
    const previewFriends =
        showMoney && !noSteps ? previewInvitedFriends(sortedFriends) : sortedFriends.slice(0, REWARDS_FRIENDS_PREVIEW)
    // the season sheet is all money, so ios gets the row without it
    // Only show “Next season” between seasons or after a stop, never for a hidden active campaign.
    const seasonRow = (season || !data.season || offerStopped) && (
        <RewardsSeasonRow
            season={season}
            offerStopped={offerStopped}
            onOpen={showMoney ? () => setSeasonOpen(true) : undefined}
        />
    )
    // the user's own first-spend reward. Home can close its copy for a week, so this one has no close button
    const myOffer = showMoney && !offerStopped && !inviting && data.myFriendOffer && (
        <FriendOfferCard offer={data.myFriendOffer} onActed={() => openDetails(() => {})} />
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
            <PageStack className="@container">
                <NavHeader
                    titleClassName={REWARDS_NAV_TITLE_CLASSES}
                    title={inviting ? t('inviteFriends') : t('title')}
                    onPrev={inviting ? closeInvite : onBack}
                    rightElement={
                        showMoney &&
                        (!empty || showOfferCard) && (
                            <RewardsInfoButton
                                label={inviting ? t('inviteHowTitle') : t('howTitle')}
                                testId="rewards-how-it-works-link"
                                onClick={() => openDetails(() => setHowItWorksOpen(true))}
                            />
                        )
                    }
                />
                <div className="flex flex-col gap-6">
                    {showOfferCard ? (
                        <div className={twMerge('flex flex-col gap-4', inviting && !empty && 'app-arrival')}>
                            <RewardsOfferCard
                                offer={offer}
                                me={personFrom(user?.user)}
                                sharing={inviting}
                                onInvite={invite}
                            />
                            {myOffer}
                            {seasonRow}
                        </div>
                    ) : (
                        <div className="flex flex-col gap-4">
                            <Card
                                className="flex flex-col items-center gap-4 p-6 text-center @max-[15rem]:px-2"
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
                                            <p className="text-heading-xl text-foreground-primary @max-[15rem]:text-heading-m">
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
                                <Button
                                    variant="primary"
                                    className="w-full"
                                    onClick={invite}
                                    data-testid="rewards-invite"
                                >
                                    {t('inviteFriends')}
                                </Button>
                            </Card>
                            {myOffer}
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

                    {!inviting && data.friends.length > 0 && (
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
                                <h2 className="text-heading-card text-foreground-primary">
                                    {data.friends.length > REWARDS_FRIENDS_PREVIEW
                                        ? t('peopleInvitedCount', { count: data.friends.length })
                                        : t('peopleInvited')}
                                </h2>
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
                                onSelect={(selected) => openDetails(() => setFriend(selected))}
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
                onClose={() => setFriend(null)}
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
                    <RewardsHowItWorksSheet
                        open={howItWorksOpen}
                        onClose={() => setHowItWorksOpen(false)}
                        season={season}
                        onShowTargets={
                            inviting
                                ? () => {
                                      setHowItWorksOpen(false)
                                      setSeasonOpen(true)
                                  }
                                : undefined
                        }
                    />
                    {season && (
                        <RewardsSeasonSheet
                            season={season}
                            onInvite={canInviteForReward ? invite : undefined}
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
            <RewardsInvite
                active={inviteOpen || (inviteView && !awaitingOffer)}
                requested={inviteOpen}
                onClose={() => {
                    setInviteOpen(false)
                    // Dismissing a manually opened invite also consumes a still-pending deep link.
                    if (inviteView && !inviting) closeInvite()
                }}
                username={user?.user.username ?? ''}
                offer={offer}
            />
        </PageContainer>
    )
}
