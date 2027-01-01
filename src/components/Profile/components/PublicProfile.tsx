'use client'

import HandThumbsUp from '@/assets/illustrations/hand-thumbs-up.svg'
import { LOGO, WORDMARK } from '@/assets/brand'
import { Button } from '@/components/0_Bruddle/Button'
import NavHeader from '@/components/Global/NavHeader'
import HomeHistory from '@/components/Home/HomeHistory'
import { ANALYTICS_EVENTS, REFERRAL_SOURCES } from '@/constants/analytics.consts'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import posthog from 'posthog-js'
import ProfileHeader from './ProfileHeader'
import { useState, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { invitesApi } from '@/services/invites'
import { usePerson } from '@/lib/person/usePerson'
import { useRouter } from 'next/navigation'
import { isCapacitor } from '@/utils/capacitor'
import { requestUrl } from '@/utils/native-routes'
import Card from '@/components/Global/Card'
import { toInviteCode } from '@/utils/general.utils'
import { useAuth } from '@/context/authContext'
import { useGuestStoreHandoff } from '@/hooks/useGuestStoreHandoff'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useRequestContact } from '@/hooks/useRequestContact'
import { Callout } from '@/components/0_Bruddle/Callout'
import { useUserInteractions } from '@/hooks/useUserInteractions'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import BadgesRow from '@/components/Badges/BadgesRow'
import { stashInvite } from '@/utils/invite-stash'
import { EInviteType } from '@/services/services.types'

interface PublicProfileProps {
    username: string
    isLoggedIn?: boolean
    onSendClick?: () => void
}

const PublicProfile: React.FC<PublicProfileProps> = ({ username, isLoggedIn = false, onSendClick }) => {
    const t = useTranslations('profile.publicProfile')
    const tNav = useTranslations('navigation')
    const tRequest = useTranslations('request')
    const requestContact = useRequestContact(username, isLoggedIn)
    // Keyed by username: the [...recipient] route reuses this component
    // instance across profiles, and the next owner's query starts empty, so no
    // render paints the previous owner beside the new name.
    const { person, profile } = usePerson(username)
    const profileUserId = profile?.userId ?? null
    const isKycVerified = profile?.isVerified ?? false
    const profileBadges = profile?.badges ?? []
    const router = useRouter()
    const goBack = useSafeBack('/home')
    const { user, isFetchingUser } = useAuth()
    const isSelfProfile = user?.user.username?.toLowerCase() === username.toLowerCase()
    const [showInviteModal, setShowInviteModal] = useState(false)
    const [isJoining, setIsJoining] = useState(false)
    // handle send button click
    const handleSend = () => {
        if (onSendClick) {
            onSendClick()
        }
    }

    // migration window: web signup is closed, so the guest CTA has to be able to
    // hand off to the app stores instead of routing into a dead signup.
    const { interceptGuestCta, storeHandoffModal } = useGuestStoreHandoff({
        trackImpressionWhenGuest: !isFetchingUser && !isLoggedIn,
    })

    // Gated on isFetchingUser: every visitor looks logged-out during the pre-auth
    // flash. Keyed by username because the [...recipient] route reuses this
    // component instance across profile navigations.
    const referralImpressionForUsername = useRef<string | null>(null)
    useEffect(() => {
        if (isFetchingUser || isLoggedIn || referralImpressionForUsername.current === username) return
        referralImpressionForUsername.current = username
        posthog.capture(ANALYTICS_EVENTS.REFERRAL_CTA_SHOWN, {
            source: REFERRAL_SOURCES.PUBLIC_PROFILE_GUEST,
            link_type: 'invite_code',
            // the guest's profile view, stamped like INVITE_PAGE_VIEWED: the owner is the inviter
            inviter_username: toInviteCode(username),
        })
    }, [isFetchingUser, isLoggedIn, username])

    // The store opens inside the click gesture, before a click-time check could answer, so the owner check runs
    // ahead of the tap and the hand-off names the inviter only once it passed (same query as /invite).
    const inviteCode = toInviteCode(username)
    const {
        data: inviteValidation,
        isLoading: ownerCheckPending,
        isError: ownerCheckFailed,
    } = useQuery({
        queryKey: ['validateInviteCode', inviteCode],
        queryFn: () => invitesApi.validateInviteCode(inviteCode),
        enabled: !isFetchingUser && !isLoggedIn,
        // Join waits for this check, and a tap after a failure validates again, so retries only keep it disabled
        retry: false,
    })
    const ownerVerified = !!inviteValidation?.onboardingResolved && inviteValidation.username === inviteCode

    // Every public profile is deliberately an invite door (Konrad, Aug 2026) —
    // bare `peanut.me/<username>` links credit their owner retroactively.
    const handleJoinClick = async () => {
        // A tap during the pre-auth flash would write someone else's invite code
        // into an already-authenticated session's cookies.
        if (isFetchingUser || isJoining) return
        setShowInviteModal(false)
        setIsJoining(true)
        const code = inviteCode
        // Started but NOT awaited: the handoff calls window.open, which iOS blocks
        // in a promise continuation, so it has to run inside the click gesture. It
        // opens `_blank`, so this tab lives on and the cookie write below lands
        // (true store-hop attribution: TASK-21044).
        const validation = inviteValidation ? Promise.resolve(inviteValidation) : invitesApi.validateInviteCode(code)
        // A failed check leaves the owner unknown, and a hand-off without an inviter would name the stashed one, so
        // the guest goes to /invite, which validates again and hands off the owner. A negative answer still hands
        // off: the owner cannot be credited, and the stash keeps an earlier inviter, as the web signup does.
        const intercepted = !ownerCheckFailed && interceptGuestCta(ownerVerified ? { invite: code } : undefined)
        try {
            const { onboardingResolved, username: inviterUsername } = await validation.catch(() => ({
                onboardingResolved: false,
                username: '',
            }))
            // Credit ONLY the profile owner: the API's legacy-code fallback can
            // resolve a mistyped handle to a DIFFERENT real user (`maria23` → `maria`).
            // Session scope, no expiryDays — a poisoned cookie outlives this page
            // and locks setup past the only screen with Log In (PR #2346).
            const resolvedToOwner = !!onboardingResolved && inviterUsername === code
            if (resolvedToOwner) stashInvite(code, EInviteType.DIRECT)
            posthog.capture(ANALYTICS_EVENTS.REFERRAL_CTA_CLICKED, {
                source: REFERRAL_SOURCES.PUBLIC_PROFILE_GUEST,
                link_type: resolvedToOwner ? 'invite_code' : 'none',
            })
            if (intercepted) return
            // Unresolvable and mismatched codes still navigate — /invite owns the
            // messaging. Native strips /invite; /setup?step=signup is its stand-in
            // (the stash above already carries the code, and ONLY when it
            // resolved to the owner).
            router.push(isCapacitor() ? '/setup?step=signup' : `/invite?code=${code}`)
        } finally {
            setIsJoining(false)
        }
    }

    // One element, two doors — the guest card and the Request-gate modal. Disabled while the owner check runs:
    // a hand-off without an inviter falls back to the invite stash, which may name an earlier inviter.
    const joinCtaButton = (
        <Button
            variant="primary"
            shadowSize="4"
            className="w-full"
            disabled={isJoining || ownerCheckPending}
            onClick={handleJoinClick}
        >
            {t('joinCta')}
        </Button>
    )

    // interaction-status is the complete "sent money before" source (covers send-link
    // claims etc., unlike the profile payload's narrow received-from-you sum); stays
    // false (neutral) until the query resolves.
    const { interactions } = useUserInteractions(isLoggedIn && profileUserId ? [profileUserId] : [])
    const haveSentMoneyToUser = !!profileUserId && (interactions[profileUserId] ?? false)

    // respect profile owner's showFullName preference: use fullName only if showFullName is true, otherwise use username
    const displayName = profile?.showFullName && profile.fullName ? profile.fullName : username

    return (
        <div className="flex min-h-inherit w-full flex-col gap-8">
            {/* Logo - Only shown in guest view */}
            <div>
                {!isLoggedIn ? (
                    <div className="flex items-center gap-2">
                        <Image src={LOGO} alt={t('peanutMascotAlt')} height={24} />
                        <Image src={WORDMARK} alt={t('peanutLogoTextAlt')} height={12} />
                    </div>
                ) : (
                    <NavHeader onPrev={goBack} hideLabel />
                )}
            </div>

            <div className="space-y-8">
                {/* Profile Header - Using the reusable component */}
                <ProfileHeader
                    showShareButton={false}
                    name={displayName}
                    username={username}
                    isVerified={isKycVerified}
                    className="mb-6"
                    haveSentMoneyToUser={haveSentMoneyToUser}
                    person={person}
                />

                {/* Action Buttons */}
                {!isSelfProfile && (
                    <div className="flex items-center justify-normal gap-4">
                        <Button
                            onClick={handleSend}
                            variant="primary"
                            shadowSize="4"
                            icon="arrow-up-right"
                            className="w-1/2"
                        >
                            {tNav('send')}
                        </Button>

                        <Button
                            disabled={isLoggedIn && (!requestContact.data || requestContact.isError)}
                            onClick={() => {
                                if (isLoggedIn) {
                                    router.push(requestUrl(username))
                                } else {
                                    setShowInviteModal(true)
                                }
                            }}
                            variant="primary"
                            shadowSize="4"
                            icon="arrow-down-left"
                            className="w-1/2"
                        >
                            {/* Not navigation.request: that labels the user's OWN
                                Request flow, and es-419 renders it "Recibir" —
                                receiving, which is not what this button does to
                                someone else's profile. */}
                            {t('requestAction')}
                        </Button>
                    </div>
                )}

                {isLoggedIn &&
                    !isSelfProfile &&
                    !requestContact.isLoading &&
                    (!requestContact.data || requestContact.isError) && (
                        <Callout priority="helper">
                            {tRequest(
                                requestContact.isError ? 'errors.contactsUnavailable' : 'errors.moneyContactsOnly'
                            )}
                        </Callout>
                    )}

                {/* badges row */}
                <BadgesRow badges={profileBadges} isSelfProfile={isSelfProfile} />

                {/* Show create account box to guest users */}
                {!isLoggedIn && (
                    <Card position="solo" className="flex flex-col gap-4 p-4 text-center">
                        <div className="flex flex-col gap-2">
                            <div className="flex items-center justify-center gap-2">
                                <Image src={HandThumbsUp.src} alt={t('joinPeanutAlt')} width={20} height={20} />
                                <h2 className="text-heading-card text-foreground-primary">{t('joinPeanut')}</h2>
                                <Image
                                    src={HandThumbsUp.src}
                                    className="scale-x-[-1] transform"
                                    alt={t('joinPeanutAlt')}
                                    width={20}
                                    height={20}
                                />
                            </div>
                            <p>{t('invitedLine', { username })}</p>
                        </div>
                        {joinCtaButton}
                    </Card>
                )}

                {/* Show history to logged in users  */}
                {isLoggedIn && (
                    <div>
                        {/* Each viewer gets their own live Activity buffer. */}
                        <HomeHistory key={user?.user.userId} username={username} />
                        {isSelfProfile && (
                            <p className="mt-3 mb-1 text-center text-body-s text-foreground-secondary">
                                {t('activityPrivateNote')}
                            </p>
                        )}
                    </div>
                )}

                {storeHandoffModal}

                {/* Logged-out guests get the same crediting door as the profile
                    card. Registered users route directly above; app access is no
                    longer invite-gated. */}
                <Drawer
                    open={showInviteModal}
                    onOpenChange={(isOpen) => {
                        if (!isOpen) setShowInviteModal(false)
                    }}
                >
                    <DrawerContent>
                        <div className="flex flex-col items-center gap-4 pt-1 pb-6 text-center">
                            <IconBubble icon="user" color="yellow" />
                            <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                                <DrawerTitle>{t('noInviteTitle')}</DrawerTitle>
                                <DrawerDescription>{t('invitedLine', { username })}</DrawerDescription>
                            </DrawerHeader>
                            {joinCtaButton}
                        </div>
                    </DrawerContent>
                </Drawer>
            </div>
        </div>
    )
}

export default PublicProfile
