'use client'
import { useHydrationSnapshot } from '@/utils/native-platform'
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import Loading from '../Global/Loading'
import ValidationErrorView from '../Payment/Views/Error.validation.view'
import InvitesPageLayout from './InvitesPageLayout'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useRouter, useSearchParams } from 'next/navigation'
import { invitesApi } from '@/services/invites'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/authContext'
import { EInviteType } from '@/services/services.types'
import { getValidRedirectUrl, saveRedirectUrl } from '@/utils/general.utils'
import { useGuestStoreHandoff } from '@/hooks/useGuestStoreHandoff'
import { useDeviceType } from '@/hooks/useGetDeviceType'
import { STORE_NAME } from '@/constants/migration.consts'
import { buildDeferredPayload } from '@/utils/deferred-link'
import { buildIosOpenPeanutUrl } from '@/utils/in-app-handoff'
import { storeForDevice, storeIcon } from '@/utils/migration.utils'
import { useLogin } from '@/hooks/useLogin'
import { useLoginRecovery } from '@/hooks/useLoginRecovery'
import { LoginRecoveryDrawer } from '@/components/Setup/Views/LoginRecoveryDrawer'
import { useToast } from '@/components/0_Bruddle/Toast'
import UnsupportedBrowserModal from '../Global/UnsupportedBrowserModal'
import { isLikelyWebview } from '@/components/Setup/Setup.utils'
import posthog from 'posthog-js'
import { useTranslations } from 'next-intl'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { profileUrl } from '@/utils/native-routes'
import { captureException } from '@sentry/nextjs'
import {
    badgeCampaignsFromSearchParams,
    queuePendingBadgeCampaigns,
    sanitizeBadgeCampaignIdentities,
} from './badge-campaign-context'
import {
    claimAndSettlePendingBadgeCampaigns,
    isConfirmedBadgeCampaignClaim,
    isUnavailableBadgeCampaignClaim,
} from '@/services/badge-campaigns'
import { getPasskeyErrorCode, getPasskeyErrorSetupKey } from '@/utils/webauthn.utils'
import { stashAcquisitionInvite, stashInvite } from '@/utils/invite-stash'
import { referralOfferOpen, referralOfferValues } from '@/utils/referral-offer.utils'
import { useReferralOfferLive } from '@/features/kill-switches/useKillSwitches'
import { findSharedBadge, SHARED_BADGE_PARAM, sharedBadgeCode } from '@/components/Badges/badge.utils'
import { BadgeImage } from '@/components/Badges/BadgeImage'
import { personQuery } from '@/lib/person/personQuery'

function InvitePageContent() {
    const browserOrigin = useHydrationSnapshot<string | null>(
        () => window.location.origin,
        () => null
    )
    const t = useTranslations('invites')
    const offerLive = useReferralOfferLive()
    const tSetup = useTranslations('setup')
    const tMigration = useTranslations('migration')
    const tLanding = useTranslations('setupRedesign.landing')
    const toast = useToast()
    const searchParams = useSearchParams()
    // trim trailing '?' from invite code to handle qr codes with ? at the end
    const inviteCode = searchParams.get('code')?.toLowerCase().replace(/\?+$/, '')
    const redirectUri = searchParams.get('redirect_uri')
    const safeRedirectUri = redirectUri ? getValidRedirectUrl(redirectUri, '', browserOrigin) : ''
    // a label only: it shows which badge the inviter shared and never awards one
    const badgeCode = sharedBadgeCode(searchParams.get(SHARED_BADGE_PARAM))
    const { user, isFetchingUser, fetchUser } = useAuth()

    // Badge campaign identities are opaque and backend-owned. The canonical
    // namespace wins over legacy/UTM transports; inviter `code` is unrelated.
    const urlBadgeCampaigns = useMemo(() => badgeCampaignsFromSearchParams(searchParams), [searchParams])
    const hasUrlBadgeCampaigns = urlBadgeCampaigns.length > 0

    const router = useRouter()
    const { handleLoginClick, isLoggingIn } = useLogin()
    const { deviceType } = useDeviceType()
    const { offersRecovery, openRecovery, recoveryDrawer } = useLoginRecovery({
        onRetry: () => handleLoginWithBadgeCampaign(),
        onSignUp: () => handleClaim(),
    })
    const [isClaimingBadgeCampaigns, setIsClaimingBadgeCampaigns] = useState(false)
    const [showsBrowserNotice, setShowsBrowserNotice] = useState(false)
    const hasStartedBadgeClaimingRef = useRef(false)

    // Track if we should show content (prevents flash)
    const [shouldShowContent, setShouldShowContent] = useState(false)

    const {
        data: inviteCodeData,
        isLoading,
        isError,
    } = useQuery({
        queryKey: ['validateInviteCode', inviteCode],
        queryFn: () => invitesApi.validateInviteCode(inviteCode!),
        enabled: !!inviteCode,
    })

    // A published code-only compatibility path may carry backend-owned
    // acquisition metadata. Combining that typed descriptor with explicit URL
    // identities is not code inference: the browser forwards both opaque tags
    // to the same canonical claim endpoint.
    const legacyAcquisition = inviteCodeData?.legacyAcquisition
    const acquisitionBadgeCampaigns = useMemo(
        () =>
            sanitizeBadgeCampaignIdentities([
                ...urlBadgeCampaigns,
                ...(legacyAcquisition ? [legacyAcquisition.campaignTag] : []),
            ]),
        [urlBadgeCampaigns, legacyAcquisition]
    )
    const hasAcquisitionBadgeCampaigns = acquisitionBadgeCampaigns.length > 0

    // the public profile is the only sessionless source of the badge's name and art
    const inviterUsername = inviteCodeData?.onboardingResolved ? inviteCodeData.username : ''
    const { data: inviterProfile } = useQuery({
        ...personQuery(inviterUsername),
        enabled: !!badgeCode && !!inviterUsername && !inviteCodeData?.isSystemInvite,
    })

    // Invalid invite code (only reachable when an invite code was supplied).
    // A badge-campaign-only link has no inviter to validate. When a code is present,
    // it must validate independently; badge campaigns never make a bad inviter valid.
    const hasValidInvite = !!inviteCode && !!inviteCodeData?.onboardingResolved && !!inviteCodeData.username
    const isDeadBareLink = !inviteCode && !hasUrlBadgeCampaigns
    const showsInvalidInvite =
        !!inviteCode && !hasUrlBadgeCampaigns && !legacyAcquisition && (isError || !hasValidInvite)

    // migration window: guest CTAs hand off to the stores like the other guest
    // entry points (claim/request/pay). impression fires only when the CTA
    // actually renders — never on the pre-auth flash, the invalid-invite error
    // view, or the dead-bare-link redirect.
    const { interceptGuestCta, storeHandoffModal, handoffActive } = useGuestStoreHandoff({
        trackImpressionWhenGuest: shouldShowContent && !user?.user && !isDeadBareLink && !showsInvalidInvite,
    })

    // A signed-out visitor carries a valid invite from the moment the page shows it, not only from a tap on the
    // store button: blind QA (release 171) left /invite?code=hugo for /setup another way, and the inviter step
    // came up empty. A view is passive: it binds only at registration, never to an account that logs in, and
    // never replaces a chosen invite or a pending retry. Landing names the inviter and the step opens filled.
    const carriesInvite = !isFetchingUser && !user?.user && hasValidInvite
    useEffect(() => {
        if (carriesInvite) stashAcquisitionInvite(inviteCode)
    }, [carriesInvite, inviteCode])

    // track invite page view (ref guard prevents duplicate fires when shouldShowContent toggles)
    const hasTrackedPageView = useRef(false)
    useEffect(() => {
        if (shouldShowContent && inviteCodeData?.onboardingResolved && !hasTrackedPageView.current) {
            hasTrackedPageView.current = true
            posthog.capture(ANALYTICS_EVENTS.INVITE_PAGE_VIEWED, {
                invite_code: inviteCode,
                inviter_username: inviteCodeData.username,
                badge_code: badgeCode,
                device_platform: deviceType,
            })
        }
    }, [shouldShowContent, inviteCodeData, inviteCode, badgeCode, deviceType])

    // determine if we should show content based on user state
    useEffect(() => {
        if (isFetchingUser) {
            setShouldShowContent(false)
            return
        }
        // wait for the invite query if there is one
        if (inviteCode && isLoading) {
            setShouldShowContent(false)
            return
        }
        // A logged-in visitor on either claim path will be auto-routed by the
        // effect below — keep the loading spinner so they don't see the CTA flash.
        const canClaimBadgeCampaign = hasAcquisitionBadgeCampaigns
        if (user?.user && (canClaimBadgeCampaign || (!redirectUri && inviteCodeData?.onboardingResolved))) {
            setShouldShowContent(false)
            return
        }
        setShouldShowContent(true)
    }, [user, isFetchingUser, redirectUri, inviteCodeData, isLoading, hasAcquisitionBadgeCampaigns, inviteCode])

    // Logged-in auto-claim. Inviter attribution and badge acquisition are
    // independent inputs: a bad inviter is ignored without blocking a valid
    // badge campaign, and a badge campaign never makes a bad inviter valid.
    useEffect(() => {
        if (!user?.user || isFetchingUser || hasStartedBadgeClaimingRef.current) return
        // wait for invite-code validation when there is one
        if (inviteCode && (isLoading || !inviteCodeData)) return

        const hasValidInvite = !!inviteCodeData?.onboardingResolved && !!inviteCodeData.username
        const isInviteAutoClaim = !redirectUri && hasValidInvite
        const canClaimBadgeCampaign = hasAcquisitionBadgeCampaigns
        if (!isInviteAutoClaim && !canClaimBadgeCampaign) return

        hasStartedBadgeClaimingRef.current = true

        if (canClaimBadgeCampaign) {
            setIsClaimingBadgeCampaigns(true)
            const queuedBadgeCampaigns = queuePendingBadgeCampaigns(acquisitionBadgeCampaigns, 30)
            void claimAndSettlePendingBadgeCampaigns(queuedBadgeCampaigns)
                .then(async (batch) => {
                    const confirmed = batch.claims.filter(isConfirmedBadgeCampaignClaim)
                    if (confirmed.length > 0) {
                        try {
                            await fetchUser()
                        } catch (error) {
                            captureException(error, { tags: { error_type: 'campaign_profile_refresh_failed' } })
                        }
                    }

                    const unavailable = batch.claims.filter(isUnavailableBadgeCampaignClaim)
                    const retryable = batch.pending.length > 0
                    if (unavailable.length > 0) {
                        // Pre-joined into ONE string, matching useZeroDev.ts. Sentry's
                        // console integration serializes each console argument, so an
                        // object holding an array of claims landed in the issue as the
                        // literal "[object Object]" — which campaign and why, the only
                        // two facts worth logging, were both unreadable. Keep the
                        // message constant so Sentry groups these into one issue.
                        console.warn(
                            'Badge campaign unavailable; continuing normally',
                            unavailable.map(({ badgeCampaign, outcome }) => `${badgeCampaign}=${outcome}`).join(', ')
                        )
                    }
                    if (retryable) {
                        captureException(new Error('invite-page campaign claim retained for retry'), {
                            tags: { error_type: 'campaign_claim_retryable' },
                            extra: { pendingCampaigns: batch.pending, claims: batch.claims },
                        })
                    }

                    // A validated caller continuation (notably a pending financial
                    // claim) outranks everything. Bespoke campaign destinations
                    // retired with TASK-21226 — a campaign acquisition lands on
                    // /home, a plain valid invite on the inviter's profile.
                    const destination =
                        safeRedirectUri ||
                        (legacyAcquisition ? '/home' : hasValidInvite ? profileUrl(inviteCodeData!.username!) : '/home')
                    router.push(destination)
                })
                .catch((error) => {
                    captureException(error, { tags: { error_type: 'campaign_claim_unexpected_failure' } })
                    router.push(
                        safeRedirectUri ||
                            (legacyAcquisition
                                ? '/home'
                                : hasValidInvite
                                  ? profileUrl(inviteCodeData!.username!)
                                  : '/home')
                    )
                })
            return
        }

        // No badge campaign on a validated invite → route to inviter profile.
        if (hasValidInvite) {
            router.push(profileUrl(inviteCodeData!.username!))
        }
    }, [
        user,
        inviteCodeData,
        isLoading,
        isFetchingUser,
        router,
        acquisitionBadgeCampaigns,
        hasAcquisitionBadgeCampaigns,
        redirectUri,
        safeRedirectUri,
        fetchUser,
        inviteCode,
        legacyAcquisition,
    ])

    // A bare link that resolves to nothing claimable — unknown ?campaign= value,
    // a stray tracking param swept up by the root-domain redirect, an empty
    // ?code= — gets the landing page, not the invalid-invite error. That screen
    // is reserved for links that actually carried an invite code. Safe from a
    // redirect loop: the root redirect only fires when the params are present,
    // and we replace with a bare '/'.

    const handleClaim = () => {
        posthog.capture(ANALYTICS_EVENTS.INVITE_CLAIM_CLICKED, {
            invite_code: inviteCode,
            inviter_username: inviterUsername || undefined,
            campaign_tags: acquisitionBadgeCampaigns,
            badge_code: badgeCode,
            // the `platform` super property says only "web" here; this names the phone the friend installs on
            device_platform: deviceType,
        })

        const hasBackendLegacyAcceptance = !!inviteCode && !!inviteCodeData?.success && !!legacyAcquisition
        if (hasValidInvite || hasBackendLegacyAcceptance) {
            // Cookies so the app handoff, signup, and registration all see the invite.
            stashInvite(inviteCode, EInviteType.PAYMENT_LINK)
        }
        // Explicit URL acquisition survives signup in the shared cookie.
        // Backend legacy acquisition is processed by `/invites/accept`, whose
        // typed claim result is consumed after registration.
        if (hasUrlBadgeCampaigns) queuePendingBadgeCampaigns(urlBadgeCampaigns)

        // A desktop download QR opens on another device, so the inviter must
        // travel in the handoff rather than relying on this browser's cookies.
        if (
            !user?.user &&
            interceptGuestCta({
                invite: hasValidInvite || hasBackendLegacyAcceptance ? inviteCode : undefined,
                dest: safeRedirectUri || undefined,
            })
        ) {
            // keep the mid-flow destination (e.g. a pending claim) recoverable
            // after the store round-trip, same as handleLoginWithBadgeCampaign
            if (safeRedirectUri) saveRedirectUrl()
            return
        }

        const signupUrl = redirectUri
            ? `/setup?step=signup&redirect_uri=${encodeURIComponent(redirectUri)}`
            : '/setup?step=signup'
        router.push(signupUrl)
    }

    const handleLoginWithBadgeCampaign = () => {
        // Passkeys fail in social in-app browsers, so logging in needs a real browser. The
        // claim button only opens the store, which works there, so it stays reachable.
        if (isLikelyWebview()) return setShowsBrowserNotice(true)
        // Existing-user login does not call `/invites/accept`, so queue both
        // explicit and backend-resolved compatibility acquisition for the
        // authenticated recovery flow.
        if (hasAcquisitionBadgeCampaigns) {
            queuePendingBadgeCampaigns(acquisitionBadgeCampaigns, 30)
            // Return to this acquisition boundary after the passkey ceremony so
            // the authenticated page can settle and present the badge before its
            // normal-app fallback.
            saveRedirectUrl()
        }
        // PasskeyError carries curated copy; without this catch a cancelled
        // passkey prompt becomes an unhandled rejection and a Sentry event.
        // Known codes render the translated catalog copy instead of the
        // error's hardcoded English message.
        handleLoginClick().catch((error: unknown) => {
            if (offersRecovery(getPasskeyErrorCode(error))) return openRecovery()
            const i18nKey = getPasskeyErrorSetupKey(error)
            toast.error(i18nKey ? tSetup(i18nKey) : (error instanceof Error && error.message) || tSetup('loginFailed'))
        })
    }

    const [iosOpenAppHref, setIosOpenAppHref] = useState<string | null>(null)
    const opensStoreForIos = handoffActive && !user?.user && storeForDevice(deviceType) === 'ios'
    const hasBackendLegacyForHref = !!inviteCode && !!inviteCodeData?.success && !!legacyAcquisition
    const acquisitionBadgeKey = acquisitionBadgeCampaigns.join(',')

    const handleOpenAppClick = () => {
        posthog.capture(ANALYTICS_EVENTS.INVITE_CLAIM_CLICKED, {
            invite_code: inviteCode,
            inviter_username: inviterUsername || undefined,
            campaign_tags: acquisitionBadgeCampaigns,
            badge_code: badgeCode,
            device_platform: deviceType,
            via: 'open_app',
        })
        if (hasValidInvite || hasBackendLegacyForHref) {
            stashInvite(inviteCode, EInviteType.PAYMENT_LINK)
        }
        if (hasUrlBadgeCampaigns) queuePendingBadgeCampaigns(urlBadgeCampaigns)
        if (safeRedirectUri) saveRedirectUrl()
    }
    useEffect(() => {
        if (!opensStoreForIos) {
            setIosOpenAppHref(null)
            return
        }
        try {
            const rawPayload = buildDeferredPayload(
                safeRedirectUri || undefined,
                hasValidInvite || hasBackendLegacyForHref ? inviteCode : undefined,
                'ios'
            )
            const params = new URLSearchParams(rawPayload)
            const existingBadges = new Set(params.getAll('badge_campaign'))
            for (const slug of acquisitionBadgeKey ? acquisitionBadgeKey.split(',') : []) {
                if (slug && !existingBadges.has(slug)) params.append('badge_campaign', slug)
            }
            setIosOpenAppHref(buildIosOpenPeanutUrl(params.toString()))
        } catch {
            setIosOpenAppHref(null)
        }
    }, [opensStoreForIos, safeRedirectUri, hasValidInvite, hasBackendLegacyForHref, inviteCode, acquisitionBadgeKey])

    useEffect(() => {
        if (isDeadBareLink) router.replace('/')
    }, [isDeadBareLink, router])

    if (isClaimingBadgeCampaigns || !shouldShowContent || isDeadBareLink) {
        return <Loading variant="mascot" coverFullScreen />
    }

    if (showsInvalidInvite) {
        return (
            <div className="my-auto space-y-4 flex h-dvh w-screen flex-col items-center justify-center px-6">
                <ValidationErrorView
                    title={t('invalidCodeTitle')}
                    message={t('invalidCodeMessage')}
                    buttonText={tSetup('landing.signUp')}
                    redirectTo="/setup"
                />
            </div>
        )
    }

    // A bare badge-campaign link is the localized "vanity claim" case: the badge
    // is the reason to sign up, and there is no inviter to name. The FE no longer
    // classifies skip-vs-vanity — the backend owns that — so both collapse here.
    const isBadgeCampaignOnly = hasAcquisitionBadgeCampaigns && !hasValidInvite
    // our own pages link here with the company code: no person invited this visitor, so the page names nobody
    const isSystemInvite = hasValidInvite && inviteCodeData?.isSystemInvite === true
    const title = isBadgeCampaignOnly
        ? t('vanityTitle')
        : isSystemInvite
          ? tMigration('qr.title')
          : t('inviterTitle', { username: inviteCodeData?.username ?? '' })
    // no country is sent, so the api decides the visitor's market by the request's ip. the global switch stays: in the
    // team phase (TASK-25295) it is off, because a visitor has no account on the team list and would earn nothing
    const showsOffer =
        !isBadgeCampaignOnly && inviteCodeData?.referralOfferEligible === true && referralOfferOpen(offerLive)
    const sharedBadge =
        isBadgeCampaignOnly || isSystemInvite ? null : findSharedBadge(inviterProfile?.badges, badgeCode)
    const description = isBadgeCampaignOnly
        ? t('vanityDescription')
        : isSystemInvite
          ? tLanding('sub')
          : showsOffer
            ? t('offerLine', referralOfferValues())
            : t('inviterDescription')
    // A web guest's tap opens the store, so the buttons match the web landing: the phone's
    // store leads and Log in is a text link. A computer gets the QR modal behind Download.
    const opensStore = handoffActive && !user?.user
    const store = opensStore ? storeForDevice(deviceType) : null
    const ctaLabel = store
        ? STORE_NAME[store]
        : opensStore
          ? tMigration('downloadPeanut')
          : isBadgeCampaignOnly
            ? t('vanityCta')
            : t('inviterCta')
    const loginLabel = isBadgeCampaignOnly ? t('logIn') : t('alreadyHaveAccount')

    return (
        <InvitesPageLayout pose="waving-hello">
            <div className="flex flex-grow flex-col items-end justify-center gap-6 overflow-hidden bg-background-default px-6 pt-8 pb-8 md:h-dvh md:justify-center md:gap-4">
                <div className="mx-auto w-full md:max-w-xs">
                    <div className="flex h-full flex-col justify-between gap-4 md:gap-6 md:pt-6">
                        {/* one line, not a card: the card's height pushed the log-in link below a 375x667 fold (S-1, S-2) */}
                        {sharedBadge && (
                            <p
                                data-testid="shared-badge-row"
                                className="flex items-center gap-1 text-body-s text-foreground-secondary"
                            >
                                <BadgeImage
                                    src={sharedBadge.icon}
                                    alt=""
                                    width={24}
                                    height={24}
                                    className="size-6 shrink-0 object-contain"
                                />
                                {t('badgeRowTitle', { username: inviterUsername, badge: sharedBadge.name })}
                            </p>
                        )}
                        <h1 className="text-heading-xs break-words text-foreground-primary">{title}</h1>
                        <p className="text-body-m">{description}</p>
                        {/* the app asks for the inviter after install; iOS no longer reads the link at launch */}
                        {store === 'ios' && !isBadgeCampaignOnly && !isSystemInvite && inviterUsername && (
                            <p className="text-body-xs text-foreground-secondary">
                                {t('iosTypeInviter', { username: inviterUsername })}
                            </p>
                        )}
                        <Button onClick={handleClaim} shadowSize="4" icon={store ? storeIcon(store) : undefined}>
                            {ctaLabel}
                        </Button>
                        {iosOpenAppHref && (
                            <Button
                                href={iosOpenAppHref}
                                onClick={handleOpenAppClick}
                                variant="secondary"
                                shadowSize="4"
                                className="w-full"
                            >
                                {tMigration('smartLink.openApp')}
                            </Button>
                        )}

                        {!user?.user &&
                            (opensStore ? (
                                <div className="mt-2 text-center md:mt-0">
                                    <LinkButton onClick={handleLoginWithBadgeCampaign} disabled={isLoggingIn}>
                                        {tMigration('qr.logIn')}
                                    </LinkButton>
                                </div>
                            ) : (
                                <Button
                                    disabled={isLoggingIn}
                                    loading={isLoggingIn}
                                    variant="secondary"
                                    shadowSize="4"
                                    onClick={handleLoginWithBadgeCampaign}
                                >
                                    {loginLabel}
                                </Button>
                            ))}
                    </div>
                </div>
            </div>
            {storeHandoffModal}
            <LoginRecoveryDrawer {...recoveryDrawer} />
            {/* mounted on a log-in tap only: left mounted, it covers the store button with a no-passkey notice in
                webviews that isLikelyWebview does not know, and the store needs no passkey */}
            {showsBrowserNotice && <UnsupportedBrowserModal visible onDismiss={() => setShowsBrowserNotice(false)} />}
        </InvitesPageLayout>
    )
}

export default function InvitesPage() {
    return (
        <Suspense fallback={<Loading variant="mascot" coverFullScreen />}>
            <InvitePageContent />
        </Suspense>
    )
}
