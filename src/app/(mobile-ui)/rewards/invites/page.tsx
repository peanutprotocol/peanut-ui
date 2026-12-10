'use client'

import { formatFiniteDisplay } from '@/utils/currency'

import { useNativePlatform } from '@/utils/native-platform'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import Card from '@/components/Global/Card'
import { getCardPosition } from '@/components/Global/Card/card.utils'
import NavHeader from '@/components/Global/NavHeader'
import Loading from '@/components/Global/Loading'
import TransactionAvatarBadge from '@/components/TransactionDetails/TransactionAvatarBadge'
import { VerifiedUserLabel } from '@/components/UserHeader'
import { useAuth } from '@/context/authContext'
import { invitesApi } from '@/services/invites'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useSafeBack } from '@/hooks/useSafeBack'
import STAR_STRAIGHT_ICON from '@/assets/icons/starStraight.svg'
import Image from 'next/image'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'
import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import { getInitialsFromName } from '@/utils/general.utils'
import { type PointsInvite } from '@/services/services.types'
import { formatPoints } from '@/utils/format.utils'
import { useCountUp } from '@/hooks/useCountUp'
import { useInView } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/0_Bruddle/Button'
import InviteFriendsModal from '@/components/Global/InviteFriendsModal'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'

import InviteePointsBadge from '@/components/Points/InviteePointsBadge'
import { profileUrl } from '@/utils/native-routes'
import { inviteeDisplayName } from '@/features/rewards/utils'
import { personFrom } from '@/lib/person/person'
import { RewardsV3Screen } from '@/features/rewards/v3/RewardsV3Screen'
import { useRewardsV3ScreenState } from '@/features/rewards/v3/useRewardsV3Screen'

const InvitesPage = () => {
    const nativePlatform = useNativePlatform()

    const t = useAppTranslations('rewards')
    const router = useRouter()
    const onBack = useSafeBack('/rewards')
    const { user } = useAuth()
    const [isInviteModalOpen, setIsInviteModalOpen] = useState(false)
    const listRef = useRef(null)
    const listInView = useInView(listRef, { once: true, margin: '-50px' })

    const {
        data: invites,
        isLoading,
        isError,
        error,
    } = useQuery({
        queryKey: ['invites', user?.user.userId],
        queryFn: () => invitesApi.getInvites(),
        enabled: !!user?.user.userId,
    })

    const totalPointsEarned =
        invites?.invitees?.reduce((sum: number, invite: PointsInvite) => {
            return sum + (invite.contributedPoints ?? 0)
        }, 0) || 0

    const animatedTotal = useCountUp(totalPointsEarned, {
        storageKey: 'invites_total',
        duration: 1.8,
        enabled: !isLoading && !isError,
    })

    if (isLoading) {
        return <Loading variant="mascot" />
    }

    if (isError) {
        console.error('Error loading invites:', error)
        return (
            <div className="mx-auto space-y-3 mt-6 w-full md:max-w-2xl">
                <EmptyState
                    icon="alert"
                    iconColor="red"
                    title={t('loadInvitesFailed')}
                    description={t('contactSupport')}
                />
            </div>
        )
    }

    // zero invites — the summary card and "people you invited" heading over a
    // blank list say nothing; show the canonical empty state with the existing
    // invite modal instead
    if (!invites?.invitees || invites.invitees.length === 0) {
        return (
            <PageContainer className="flex flex-col">
                <NavHeader title={t('invitesTitle')} onPrev={onBack} />
                <div className="mx-auto my-auto w-full">
                    <CenteredStatusCard
                        tone="neutral"
                        pose="worried"
                        title={t('noInvitesYet')}
                        description={t('shareInviteLinkPrompt')}
                    >
                        {' '}
                        <Button
                            variant="primary"
                            shadowSize="4"
                            size="small"
                            className="mt-2"
                            onClick={() => setIsInviteModalOpen(true)}
                        >
                            {t('shareInviteLink')}
                        </Button>
                    </CenteredStatusCard>
                </div>
                <InviteFriendsModal
                    visible={isInviteModalOpen}
                    onClose={() => setIsInviteModalOpen(false)}
                    username={user?.user.username ?? ''}
                    source="invites_page"
                />
            </PageContainer>
        )
    }

    return (
        <PageContainer className="flex flex-col">
            <NavHeader title={t('invitesTitle')} onPrev={onBack} />

            <section className="mx-auto space-y-4 mt-10 mb-auto w-full">
                {/* ios shows no money or points earned from invites (app store guideline 3.1.5, review A10) */}
                {!nativePlatform.isIOSNative && (
                    <Card className="flex flex-col items-center justify-center gap-2 p-4">
                        {invites?.summary?.totalLifetimeEarnedUsd !== undefined &&
                        (invites.summary.totalLifetimeEarnedUsd > 0 ||
                            !Number.isFinite(invites.summary.totalLifetimeEarnedUsd)) ? (
                            <>
                                <h2 className="text-center text-body-m text-foreground-primary">
                                    {t('friendsEarnedYou')}
                                </h2>
                                <span className="text-heading-m text-foreground-primary">
                                    $
                                    {formatFiniteDisplay(invites.summary.totalLifetimeEarnedUsd, 'en-US', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                        useGrouping: false,
                                    })}
                                </span>
                                <span className="flex items-center gap-1 text-body-s text-foreground-secondary">
                                    <Image src={STAR_STRAIGHT_ICON} alt={t('starAlt')} width={14} height={14} />
                                    {formatPoints(totalPointsEarned)} {t('pointsLabel', { count: totalPointsEarned })}
                                </span>
                            </>
                        ) : (
                            <>
                                <h2 className="text-center text-body-m text-foreground-primary">
                                    {t('friendsEarnedYou')}
                                </h2>
                                <span className="flex items-center gap-2">
                                    <Image src={STAR_STRAIGHT_ICON} alt={t('starAlt')} width={20} height={20} />
                                    <span className="text-heading-m text-foreground-primary">
                                        {formatPoints(animatedTotal)} {t('pointsLabel', { count: totalPointsEarned })}
                                    </span>
                                </span>
                            </>
                        )}
                    </Card>
                )}

                <h2 className="font-bold">{t('peopleYouInvited')}</h2>

                {/* Full list */}
                <div ref={listRef}>
                    {invites?.invitees?.map((invite: PointsInvite, i: number) => {
                        const username = invite.username
                        const isVerified = invite.kycVerified
                        const pointsEarned = invite.contributedPoints ?? 0
                        const displayName = inviteeDisplayName(invite)
                        return (
                            <Card
                                key={invite.inviteeId}
                                position={getCardPosition(i, invites.invitees.length)}
                                // An invitee who never finished signup has no profile to open.
                                onClick={username ? () => router.push(profileUrl(username)) : undefined}
                                className={username ? 'cursor-pointer' : undefined}
                            >
                                <div className="flex items-center justify-between gap-4">
                                    <div className="flex items-center gap-3">
                                        <TransactionAvatarBadge
                                            initials={getInitialsFromName(displayName)}
                                            // The invitee's own handle, so the letter fallback
                                            // matches their profile. An invitee without one keeps
                                            // the display name — an empty name reads as "not a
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
                                                displayName || t(username === null ? 'signupPending' : 'unnamedInvite')
                                            }
                                            username={username ?? ''}
                                            isVerified={isVerified}
                                        />
                                    </div>
                                    {/* ios ties no money or points to a friend (app store guideline 3.1.5, review A10).
                                        no points per friend anywhere: only what they earned you (decision D9) */}
                                    {!nativePlatform.isIOSNative && (
                                        <InviteePointsBadge
                                            showPoints={false}
                                            points={pointsEarned}
                                            inView={listInView}
                                            lifetimeEarnedUsd={invite.lifetimeEarnedUsd}
                                        />
                                    )}
                                </div>
                            </Card>
                        )
                    })}
                </div>
            </section>
        </PageContainer>
    )
}

// the referral v3 rewards screen and its people invited page list every friend, so this points list closes with it
const InvitesRoute = () => {
    const state = useRewardsV3ScreenState()
    const router = useRouter()
    useEffect(() => {
        if (state === 'on') router.replace('/rewards')
    }, [state, router])
    if (state === 'loading') return <Loading variant="mascot" />
    // a failed read for a user known to be on the new rewards: the same load failure as /rewards, which retries
    if (state === 'error') return <RewardsV3Screen />
    return state === 'on' ? null : <InvitesPage />
}

export default InvitesRoute
