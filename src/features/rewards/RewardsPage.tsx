'use client'

import { formatFiniteDisplay } from '@/utils/currency'

import { useNativePlatform } from '@/utils/native-platform'
import STAR_STRAIGHT_ICON from '@/assets/icons/starStraight.svg'
import { Button } from '@/components/0_Bruddle/Button'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import Card from '@/components/Global/Card'
import { getCardPosition } from '@/components/Global/Card/card.utils'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import { Icon } from '@/components/Global/Icons/Icon'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import NavigationArrow from '@/components/Global/NavigationArrow'
import InviteePointsBadge from '@/components/Points/InviteePointsBadge'
import TransactionAvatarBadge from '@/components/TransactionDetails/TransactionAvatarBadge'
import { VerifiedUserLabel } from '@/components/UserHeader'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { type PointsInvite } from '@/services/services.types'

import { shortenPoints } from '@/utils/format.utils'
import { getInitialsFromName } from '@/utils/general.utils'
import { profileUrl } from '@/utils/native-routes'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { useRewardsFlow } from './useRewardsFlow'
import { getTierBadge, getTierProgressPercent, inviteeDisplayName } from './utils'
import { twMerge } from '@/utils/tw'
import { personFrom } from '@/lib/person/person'

const InvitesGraph = dynamic(() => import('@/components/Global/InvitesGraph'), { ssr: false })
const InviteFriendsModal = dynamic(() => import('@/components/Global/InviteFriendsModal'), { ssr: false })

export function RewardsPage() {
    const nativePlatform = useNativePlatform()

    const t = useAppTranslations('rewards')
    const router = useRouter()
    const onBack = useSafeBack('/home')
    const [isInviteModalMounted, setIsInviteModalMounted] = useState(false)

    const {
        user,
        username,
        isInviteModalOpen,
        setIsInviteModalOpen,
        inviteesRef,
        inviteesInView,
        invites,
        isInvitesPending,
        isInvitesError,
        tierInfo,
        isTierInfoPending,
        isTierInfoError,
        tierInfoError,
        myGraphResult,
        cashStatus,
        animatedTotal,
    } = useRewardsFlow()
    const openInviteModal = () => {
        setIsInviteModalMounted(true)
        setIsInviteModalOpen(true)
    }

    // Tier data owns the hero and is the only request that blocks first content.
    // Invite rows, cash totals and the graph settle independently below.
    if (isTierInfoPending) {
        return <Loading variant="mascot" />
    }

    // getTierInfo catches its own failures and resolves with `data: null`, so the
    // query never reports an error. Past the guard above the request has settled,
    // so missing data means it failed.
    if (isTierInfoError || !tierInfo?.data) {
        // in the swallowed-error path both error objects are null — log the
        // settled response so the branch never prints a contentless "null"
        console.error('Error loading points data:', tierInfoError ?? { tierInfoSettledWithoutData: tierInfo })

        return (
            <div className="mx-auto space-y-3 mt-6 w-full md:max-w-2xl">
                <EmptyState
                    icon="alert"
                    iconColor="red"
                    title={t('loadPointsFailed')}
                    description={t('contactSupport')}
                />
            </div>
        )
    }

    return (
        <PageContainer className="flex flex-col">
            <NavHeader title={t('title')} onPrev={onBack} />

            <section className="mx-auto space-y-4 mt-10 mb-auto w-full">
                {/* rewards hero — pending claimable as primary, lifetime as secondary */}
                <Card className="flex flex-col gap-4 p-6">
                    {cashStatus?.success &&
                        cashStatus.data &&
                        (() => {
                            const rewards = cashStatus.data.rewards
                            // Older APIs omit rewards entirely; a present object with a missing amount is unknown.
                            const pendingUsd = rewards ? rewards.pendingUsd : 0
                            const lifetimeUsd = rewards?.lifetimeEarnedUsd ?? cashStatus.data.lifetimeEarned

                            return (
                                <div className="flex flex-col items-center gap-1">
                                    {!Number.isFinite(pendingUsd) ? (
                                        <h2 className="text-heading-l text-foreground-primary">
                                            {formatFiniteDisplay(pendingUsd)}
                                        </h2>
                                    ) : pendingUsd > 0 ? (
                                        <>
                                            <p className="text-body-s text-foreground-secondary">{t('youHave')}</p>
                                            <h2 className="text-heading-l text-foreground-primary">
                                                $
                                                {formatFiniteDisplay(pendingUsd, 'en-US', {
                                                    minimumFractionDigits: 2,
                                                    maximumFractionDigits: 2,
                                                    useGrouping: false,
                                                })}
                                            </h2>
                                            <p className="text-center text-body-s text-foreground-secondary">
                                                {t('pendingCallout')}
                                            </p>
                                        </>
                                    ) : (
                                        <p className="text-center text-body-s text-foreground-secondary">
                                            {t('noPendingRewards')}
                                        </p>
                                    )}
                                    {/* ios shows no money earned from invites (app store guideline 3.1.5, review A10) */}
                                    {!nativePlatform.isIOSNative && (
                                        <p className="mt-2 text-center text-body-s text-foreground-secondary">
                                            {t('lifetimeRewards', {
                                                amount: `$${formatFiniteDisplay(lifetimeUsd, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`,
                                            })}
                                        </p>
                                    )}
                                </div>
                            )
                        })()}

                    <Button variant="primary" shadowSize="4" onClick={openInviteModal} className="w-full">
                        {t('inviteNow')}
                    </Button>

                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-center gap-2">
                            <Image src={STAR_STRAIGHT_ICON} alt={t('starAlt')} width={16} height={16} />
                            <p className="text-body-m text-foreground-secondary">
                                {(() => {
                                    const { number, suffix } = shortenPoints(animatedTotal)
                                    return (
                                        <>
                                            {number}
                                            {suffix && <span>{suffix}</span>}
                                        </>
                                    )
                                })()}{' '}
                                {t('pointsLabel', { count: tierInfo.data.totalPoints })}
                            </p>
                        </div>

                        {/* tier progress - compact */}
                        <div className="flex items-center gap-2">
                            <Image
                                src={getTierBadge(tierInfo?.data.currentTier)}
                                alt={t('tierBadgeAlt', { tier: tierInfo?.data.currentTier })}
                                width={20}
                                height={20}
                            />
                            <div className="relative h-1 flex-1 overflow-hidden rounded-full bg-background-disabled">
                                <div
                                    className="h-full rounded-full bg-gradient-to-r from-action-primary to-action-primary-press transition-all duration-slow"
                                    style={{
                                        width: `${getTierProgressPercent(
                                            tierInfo.data.currentTier,
                                            tierInfo.data.totalPoints,
                                            tierInfo.data.nextTierThreshold
                                        )}%`,
                                    }}
                                />
                            </div>
                            {tierInfo?.data.currentTier < 2 && (
                                <Image
                                    src={getTierBadge(tierInfo?.data.currentTier + 1)}
                                    alt={t('tierBadgeAlt', { tier: tierInfo?.data.currentTier + 1 })}
                                    width={20}
                                    height={20}
                                />
                            )}
                        </div>
                        {tierInfo?.data.currentTier < 2 && tierInfo.data.pointsToNextTier !== null && (
                            <p className="text-center text-body-xs text-foreground-secondary">
                                {t('pointsToNextTier', { count: tierInfo.data.pointsToNextTier ?? 0 })}
                            </p>
                        )}
                    </div>
                </Card>

                {/* iOS presents the programme in points (see useAppTranslations);
                    the explainer is part of that framing, so web and Android skip it */}
                {nativePlatform.isIOSNative && (
                    <Card className="flex flex-col gap-3 p-6">
                        <h2 className="text-body-m-semibold">{t('howItWorks.title')}</h2>
                        <ol className="flex flex-col gap-2">
                            {(['step1', 'step2', 'step3', 'step4'] as const).map((step, i) => (
                                <li key={step} className="flex items-start gap-3 text-body-s">
                                    <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-black bg-background-accent-yellow text-label-m">
                                        {i + 1}
                                    </span>
                                    <span>{t(`howItWorks.${step}`)}</span>
                                </li>
                            ))}
                        </ol>
                    </Card>
                )}

                {/* invite graph with consolidated explanation */}
                {myGraphResult?.data && (
                    <>
                        {/* only render the graph when there are people to show — a
                            single node is just the user themselves and renders as a
                            giant lone blob (no invites yet) */}
                        {myGraphResult.data.nodes?.length > 1 && (
                            <Card className="!mt-8 overflow-hidden p-0">
                                <InvitesGraph
                                    minimal
                                    data={myGraphResult.data}
                                    height={250}
                                    backgroundColor="var(--color-background-default)"
                                    showUsernames
                                />
                            </Card>
                        )}
                        <p className="text-center text-body-s">
                            {user?.invitedBy && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => router.push(profileUrl(user.invitedBy!))}
                                        className="inline-flex cursor-pointer items-center gap-1 font-bold focus-visible:outline-[3px] focus-visible:outline-action-focus"
                                    >
                                        {user.invitedBy} <Icon name="invite-heart" size={16} />
                                    </button>{' '}
                                    {t('invitedYou')}{' '}
                                </>
                            )}
                            <br></br>
                            {t('earnWhenFriendsUse')}
                        </p>
                    </>
                )}

                {/* if user has invites: show button above people list */}
                {isInvitesPending ? (
                    <Card className="!mt-8 p-4" aria-busy="true">
                        <div className="h-5 w-40 animate-pulse rounded bg-background-disabled" />
                        <div className="mt-4 h-12 w-full animate-pulse rounded bg-background-disabled" />
                    </Card>
                ) : isInvitesError ? (
                    <EmptyState
                        icon="alert"
                        iconColor="red"
                        title={t('loadInvitesFailed')}
                        description={t('contactSupport')}
                        containerClassName="!mt-8"
                    />
                ) : invites?.invitees && invites.invitees.length > 0 ? (
                    <>
                        {/* people you invited */}
                        <button
                            type="button"
                            className="flex min-h-11 w-full cursor-pointer items-center justify-between text-left focus-visible:outline-[3px] focus-visible:outline-action-focus"
                            onClick={() => router.push('/rewards/invites')}
                        >
                            <h2 className="text-heading-card text-foreground-primary">{t('peopleYouInvited')}</h2>
                            <NavigationArrow className="text-foreground-primary" />
                        </button>

                        <div ref={inviteesRef}>
                            {invites.invitees?.slice(0, 5).map((invite: PointsInvite, i: number) => {
                                const username = invite.username
                                const isVerified = invite.kycVerified
                                const pointsEarned = invite.contributedPoints ?? 0
                                const displayName = inviteeDisplayName(invite)
                                return (
                                    <Card
                                        key={invite.inviteeId}
                                        position={getCardPosition(i, Math.min(5, invites.invitees.length))}
                                        // An invitee who never finished signup has no profile to open.
                                        onClick={username ? () => router.push(profileUrl(username)) : undefined}
                                        className={twMerge(
                                            username && 'cursor-pointer',
                                            'focus-visible:outline-[3px] focus-visible:outline-action-focus'
                                        )}
                                    >
                                        <div className="flex items-center justify-between gap-4">
                                            <div className="flex items-center gap-3">
                                                <TransactionAvatarBadge
                                                    initials={getInitialsFromName(displayName)}
                                                    // The invitee's own handle, so the letter
                                                    // fallback matches their profile. An
                                                    // invitee without one keeps the display
                                                    // name — an empty name reads as "not a
                                                    // user" and drops to a wallet icon.
                                                    userName={username || displayName || undefined}
                                                    person={personFrom(invite)}
                                                    isLinkTransaction={false}
                                                    transactionType={'send'}
                                                    size="s"
                                                />
                                            </div>
                                            <div className="min-w-0 flex-1 truncate font-roboto text-body-m">
                                                <VerifiedUserLabel
                                                    name={
                                                        displayName ||
                                                        t(username === null ? 'signupPending' : 'unnamedInvite')
                                                    }
                                                    username={username ?? ''}
                                                    isVerified={isVerified}
                                                />
                                            </div>
                                            <InviteePointsBadge
                                                points={pointsEarned}
                                                inView={inviteesInView}
                                                lifetimeEarnedUsd={invite.lifetimeEarnedUsd}
                                            />
                                        </div>
                                    </Card>
                                )
                            })}
                        </div>
                    </>
                ) : (
                    <>
                        {/* if user has no invites: canonical empty state, no button of its
                            own — "Invite now" in the hero above opens the same modal */}
                        <EmptyState
                            concept="rewards"
                            title={t('noInvitesYet')}
                            description={t('shareInviteLinkPrompt')}
                            containerClassName="!mt-8"
                        />
                    </>
                )}

                {/* Invite Modal */}
                {/* Load on first use, then keep the controlled root mounted so
                    visible=false can animate the modal closed. */}
                {isInviteModalMounted && (
                    <InviteFriendsModal
                        visible={isInviteModalOpen}
                        onClose={() => setIsInviteModalOpen(false)}
                        username={username ?? ''}
                        source="points_page"
                    />
                )}
            </section>
        </PageContainer>
    )
}
