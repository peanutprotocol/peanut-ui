'use client'

import { formatFiniteDisplay } from '@/utils/currency'

import { useNativePlatform } from '@/utils/native-platform'
import { Button } from '@/components/0_Bruddle/Button'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import Card from '@/components/Global/Card'
import { getCardPosition } from '@/components/Global/Card/card.utils'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import { Icon } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import NavigationArrow from '@/components/Global/NavigationArrow'
import InviteePointsBadge from '@/components/Points/InviteePointsBadge'
import TransactionAvatarBadge from '@/components/TransactionDetails/TransactionAvatarBadge'
import { VerifiedUserLabel } from '@/components/UserHeader'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { type PointsInvite } from '@/services/services.types'

import { getInitialsFromName } from '@/utils/general.utils'
import { profileUrl } from '@/utils/native-routes'
import { useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { useRewardsFlow } from './useRewardsFlow'
import { inviteeDisplayName } from './utils'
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
        myGraphResult,
        cashStatus,
    } = useRewardsFlow()
    const openInviteModal = () => {
        setIsInviteModalMounted(true)
        setIsInviteModalOpen(true)
    }

    return (
        <PageContainer className="flex flex-col">
            <NavHeader title={t('invitesTitle')} onPrev={onBack} />

            <section className="mx-auto space-y-4 mt-10 mb-auto w-full">
                {/* rewards hero — pending claimable as primary, lifetime as secondary */}
                <Card className="flex flex-col gap-4 p-6">
                    {/* ios shows no money earned from invites (app store guideline 3.1.5, review A10) */}
                    {!nativePlatform.isIOSNative &&
                        cashStatus?.success &&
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
                                    <p className="mt-2 text-center text-body-s text-foreground-secondary">
                                        {t('lifetimeRewards', {
                                            amount: `$${formatFiniteDisplay(lifetimeUsd, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })}`,
                                        })}
                                    </p>
                                </div>
                            )
                        })()}

                    <Button variant="primary" shadowSize="4" onClick={openInviteModal} className="w-full">
                        {t('inviteNow')}
                    </Button>
                </Card>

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
                                            {/* no points per friend: only what they earned you (decision D9) */}
                                            {!nativePlatform.isIOSNative && (
                                                <InviteePointsBadge
                                                    showPoints={false}
                                                    points={pointsEarned}
                                                    inView={inviteesInView}
                                                    lifetimeEarnedUsd={invite.lifetimeEarnedUsd}
                                                />
                                            )}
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
