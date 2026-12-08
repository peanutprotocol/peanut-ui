'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { useKycDegraded } from '@/hooks/useKycDegraded'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import posthog from 'posthog-js'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { ADDITIONAL_VERIFICATION_ROUTE, IDENTITY_DOCUMENT_MISSING_CODE } from '@/constants/kyc.consts'
import { type IconName } from '@/components/Global/Icons/Icon'
import { PeanutDoesntStoreAnyPersonalInformation } from '@/components/Kyc/PeanutDoesntStoreAnyPersonalInformation'
import NavHeader from '@/components/Global/NavHeader'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Card } from '@/components/0_Bruddle/Card'
import { DocumentRequestState } from '@/components/Kyc/DocumentRequestState'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { KycRegionRestrictedModal } from '@/components/Kyc/modals/KycRegionRestrictedModal'
import { useRegionRestrictedCta } from '@/components/Kyc/KycRegionRestrictedContent'
import { useResidenceRestrictions } from '@/hooks/useResidenceRestrictions'
import type { NextAction } from '@/types/capabilities'
import { kycActionCtaKey, kycActionTitleKey } from '@/utils/kyc-action-copy.utils'
import { offersBridgeSelfie } from '@/utils/bridge-tasks.utils'
import { BridgeSelfieChoiceDrawer } from '@/components/Kyc/BridgeSelfieChoiceDrawer'
import { isBridgeProcessingSlow } from '@/utils/kyc-processing.utils'
import type { ProviderId } from '@/types/provider.types'
import Loading from '@/components/Global/Loading'
import type { PaperworkVerificationEntry } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { usePaperworkVerificationRedirect } from '@/features/paperwork-verification/usePaperworkVerificationRedirect'
import { IdentityCheckIntroScreen } from '@/features/paperwork-verification/components/IdentityCheckIntroScreen'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import type { VerifySource } from '@/features/paperwork-verification/verifySource'
import { useWorkingAddMoneyRoute } from '@/features/add-money/useWorkingAddMoneyRoute'

/** Only add-money entry points may offer an alternate add-money route when a bank rail is blocked or waiting. */
const ADD_MONEY_WORKING_ROUTE_SOURCES: ReadonlySet<VerifySource> = new Set(['unlock_payments'])

type InitiateKycVariant =
    | 'default'
    | 'provider_rejection'
    | 'blocked'
    | 'restart_identity'
    | 'cross_region'
    | 'country_payments'
    | 'region-unavailable'
    | 'bank-unavailable'

interface InitiateKycModalProps {
    cooldownActive?: boolean
    visible: boolean
    onClose: () => void
    onVerify: () => void
    onContactSupport?: () => void
    isLoading?: boolean
    /** error message from a failed verify/resubmit attempt */
    error?: string | null
    /** when set, shows context-specific messaging instead of the generic "unlock" copy */
    variant?: InitiateKycVariant
    providerMessage?: string
    /** Stable `CapabilityReason.code` behind `providerMessage` — known codes
     *  render localized identity.reasons.* copy; unknown fall back to prose. */
    reasonCode?: string
    nextAction?: NextAction
    /** The user's next actions: a proof of address Bridge also takes as a selfie on its own page offers that under the upload. */
    nextActions?: readonly NextAction[]
    pendingSince?: string
    /** extended for the Manteca (BR/AR) flows, whose check asks questions of its own; standard elsewhere */
    prepPath?: 'standard' | 'extended'
    /** the Manteca country the extended check is for, which names its account provider */
    taxIdCountry?: 'AR' | 'BR'
    /**
     * 'modal' overlays the caller; 'page' renders the same decision as a flow
     * step. The unlock offer is /verify's full-screen intro in both forms. Both
     * share every branch below on purpose: the degraded-outage and
     * region-restricted short-circuits are the invariant this component exists
     * to centralize.
     */
    presentation?: 'modal' | 'page'
    /** page form only — the step's back affordance and header title */
    onBack?: () => void
    navTitle?: string
    /** Bridge callers name the entity here; the Manteca flows get theirs from `taxIdCountry` */
    providerId?: ProviderId
    /** test id of the intro's Continue (the unlock offers) */
    ctaTestId?: string
    /**
     * The entry point's start, for Smart Paperwork Verification: such a user
     * goes straight to /verify (or the add-later screen for this feature) and
     * never sees the unlock offer. Omit where the caller already routes them.
     */
    verifyEntry?: PaperworkVerificationEntry
    /** where the person starts the check from, for the verification funnel (`entry` on its events) */
    source?: VerifySource
}

// confirmation modal shown before starting identity check or document resubmission.
// default            → Verify start: the steps of the ID check, then Verify identity
// provider_rejection → "One more document needed"
// blocked            → "We couldn't unlock this — contact support"
// restart_identity   → "Verify with a different document" (self-fix for country mismatch);
//                      with the identity_document_missing reason code it is
//                      "Complete your verification" (the approval has no document)
// cross_region       → the same intro (identity already cleared)
// country_payments   → the same intro, for a user who has not verified yet and
//                      arrived from one country's flow
// Three states are decided HERE and outrank whatever variant the caller asked
// for: the verification outage, a region-restricted rejection, and a residence
// no bank provider onboards.
export const InitiateKycModal = ({
    visible,
    cooldownActive,
    onClose,
    onVerify,
    onContactSupport,
    isLoading,
    error,
    variant = 'default',
    providerMessage,
    reasonCode,
    nextAction,
    nextActions = [],
    pendingSince,
    prepPath = 'standard',
    taxIdCountry,
    presentation = 'modal',
    onBack,
    navTitle,
    providerId,
    ctaTestId = 'kyc-initiate-cta',
    verifyEntry,
    source = 'unlock_payments',
}: InitiateKycModalProps) => {
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    const tIdentity = useTranslations('identity')
    // the hosted check keeps the words of the Home task that also offers it
    const tHome = useTranslations('home')
    const tVerification = useTranslations('verification')
    const tRoot = useTranslations()
    // Enforced HERE rather than at each call site on purpose. Six gates open this
    // modal (add-money, withdraw, the two bank pages, and both Manteca flow
    // managers), and each one computes its variant from a rail gate that cannot
    // see WHY identity failed: a region-restricted user reads as `needs-identity`
    // (no rail + unverified) and would be offered "Unlock now" → the Sumsub SDK
    // → the same guaranteed rejection, or as `blocked-rejection` → contact
    // support. Both contradict the region screen. Short-circuiting at the one
    // component they all share makes the invariant impossible for a future call
    // site to miss.
    const { isRegionRestricted } = useIdentityVerification()
    const isKycDegraded = useKycDegraded()
    // Every gate that opens this modal unlocks a BANK rail (the two bank pages,
    // the shared country list, both Manteca flow managers, the Manteca
    // withdraw), so a residence no bank provider onboards has nothing behind
    // the offer. The gates cannot see this themselves: pre-KYC there is no rail
    // to carry `uk_resident_blocked` and no rejection to set `isRegionRestricted`,
    // so a restricted resident reads as plain `needs-identity` and would be sold
    // an ID check that unlocks nothing. Ranked BELOW the region screen (a
    // document-jurisdiction block is the more specific ending) and below the
    // outage, and it yields to `region-unavailable`, whose UK copy is more
    // specific than this country-neutral one.
    const { banking: isBankRestricted } = useResidenceRestrictions()
    const slow = isBridgeProcessingSlow(reasonCode, pendingSince)
    const reasonKey = slow ? 'reasons.bridge_processing_slow' : reasonCodeKey(reasonCode)
    const resolvedProviderMessage = reasonKey ? tIdentity(reasonKey) : providerMessage
    const isSupplementInReview = reasonCode === 'requirements_in_review'
    const descriptionTestId = isSupplementInReview ? 'kyc-supplement-in-review' : undefined
    const isRegionUnavailable = variant === 'region-unavailable'
    // Resolved once so every branch below reads one variant rather than each
    // re-checking the residence — the caller's variant is what the rail gate
    // could see, this is what the user's residence makes of it.
    // A caller may also pass 'bank-unavailable' itself: the rail's own
    // `residence_bank_restricted` refusal (resolveKycModalVariant), which covers
    // a pending residence this device's restriction read cannot see.
    const resolvedVariant: InitiateKycVariant = isBankRestricted && !isRegionUnavailable ? 'bank-unavailable' : variant
    const isBankUnavailable = resolvedVariant === 'bank-unavailable'
    const isProviderRejection = resolvedVariant === 'provider_rejection'
    const isBlocked = resolvedVariant === 'blocked'
    const isRestartIdentity = resolvedVariant === 'restart_identity'
    // The restart serves two causes. Only the missing document asks for a
    // first document rather than a different one, so the reason code picks
    // the title and the button; the description already follows the code.
    const isDocumentMissing = isRestartIdentity && reasonCode === IDENTITY_DOCUMENT_MISSING_CODE
    // Bridge's own check on its hosted page: no document to upload here, and
    // the rail's reason (often an ID message) would point at the wrong fix.
    const isHostedCheck = isProviderRejection && nextAction?.kind === 'bridge-hosted'
    const isCrossRegion = resolvedVariant === 'cross_region'
    const isCountryPayments = resolvedVariant === 'country_payments'
    const router = useRouter()
    const workingRoute = useWorkingAddMoneyRoute()
    const activeWorkingRoute =
        ADD_MONEY_WORKING_ROUTE_SOURCES.has(source) && !error && (slow || isSupplementInReview || isBlocked)
            ? workingRoute
            : null
    const openWorkingRoute = () => {
        if (!activeWorkingRoute) return
        if (presentation === 'modal') onClose()
        router.push(activeWorkingRoute.href)
    }
    // Bridge takes a selfie on its own page or a proof of address: the step reads as one more step, and its
    // Continue opens the two ways. A proof of address with no selfie choice keeps the upload below.
    const isSelfieChoice = isProviderRejection && !error && offersBridgeSelfie(nextAction, nextActions)
    const [choiceOpen, setChoiceOpen] = useState(false)
    const selfieChoice = isSelfieChoice ? (
        <BridgeSelfieChoiceDrawer
            open={choiceOpen}
            onOpenChange={setChoiceOpen}
            nested={presentation === 'modal'}
            uploading={!!isLoading}
            onTakeSelfie={() => {
                setChoiceOpen(false)
                if (presentation === 'modal') onClose()
                router.push(ADDITIONAL_VERIFICATION_ROUTE)
            }}
            onUpload={() => {
                setChoiceOpen(false)
                onVerify()
            }}
        />
    ) : null
    const regionRestrictedCta = useRegionRestrictedCta(onClose)
    const control = useKycControl(
        isKycDegraded ? 'outage' : isProviderRejection ? 'provider-request' : 'initiate-kyc',
        isProviderRejection ? 'kyc_provider_request' : 'kyc_legacy'
    )
    // Only the unlock offers start a verification; every other variant is an
    // ending of its own, and the outage and region screens outrank them all.
    const isUnlockOffer = resolvedVariant === 'default' || isCrossRegion || isCountryPayments
    const redirecting = usePaperworkVerificationRedirect(
        visible && isUnlockOffer && !cooldownActive && !isKycDegraded && !isRegionRestricted && !error,
        verifyEntry,
        source,
        presentation === 'page'
    )

    const getTitle = () => {
        if (error) return tCommon('somethingWentWrong')
        if (isRegionUnavailable) return t('initiate.titleRegionUnavailable')
        if (isBankUnavailable) return t('initiate.titleBankUnavailable')
        if (isSupplementInReview || slow) return t('processingTitle')
        if (isBlocked) return t('initiate.titleBlocked')
        if (isDocumentMissing) return t('initiate.titleIdentityDocumentMissing')
        if (isRestartIdentity) return t('initiate.titleRestartIdentity')
        if (isHostedCheck) return tHome('pendingTasks.verifyTitle')
        if (isProviderRejection) return t(kycActionTitleKey(reasonCode))
        return t('processingTitle')
    }

    const getDescription = () => {
        if (error) return t('initiate.descriptionError', { error })
        if (isRegionUnavailable) return t('initiate.descriptionRegionUnavailable')
        if (isBankUnavailable) return t('initiate.descriptionBankUnavailable')
        if (isSupplementInReview || slow) return resolvedProviderMessage
        if (isHostedCheck) return tHome('pendingTasks.verifyDescription')
        if (isSelfieChoice) return tVerification('drawers.stepBody')
        if (isBlocked) return resolvedProviderMessage || t('initiate.descriptionBlocked')
        if (isRestartIdentity) return resolvedProviderMessage || t('initiate.descriptionRestartIdentity')
        if (isProviderRejection) return resolvedProviderMessage || t('initiate.descriptionProviderRejection')
        return resolvedProviderMessage
    }

    const getCta = (): { text: string; onClick: () => void; control: string; icon?: IconName; testId?: string } => {
        // No retry and no contact-support: nobody can lift a residence block, so
        // the only useful CTA is the part of the app that still works. Same three
        // rules as KycRegionRestrictedContent, whose CTA this reuses.
        if (isBankUnavailable) {
            return { text: regionRestrictedCta.label, onClick: regionRestrictedCta.onClick, control: 'send' }
        }
        if (activeWorkingRoute) {
            return {
                text: tRoot('addMoney.workingRoute.primary', { kind: activeWorkingRoute.kind }),
                onClick: openWorkingRoute,
                control: 'other_ways',
            }
        }
        if (slow) return { text: tCommon('contactSupport'), onClick: onContactSupport ?? onClose, control: 'support' }
        if (isSupplementInReview) return { text: tCommon('gotIt'), onClick: onClose, control: 'got_it' }
        if (error || isBlocked) {
            return {
                text: tCommon('contactSupport'),
                onClick: onContactSupport ?? onClose,
                control: 'support',
            }
        }
        if (isRegionUnavailable) {
            return {
                text: t('initiate.ctaWithdrawFunds'),
                onClick: () => {
                    onClose()
                    router.push('/withdraw')
                },
                control: 'withdraw',
            }
        }
        if (isRestartIdentity) {
            const label = isDocumentMissing ? t('initiate.ctaUnlockNow') : t('initiate.titleRestartIdentity')
            return {
                text: isLoading ? tCommon('loading') : label,
                onClick: onVerify,
                control: 'restart_identity',
                icon: 'upload-cloud',
            }
        }
        if (isHostedCheck) {
            return { text: t('continueVerification'), onClick: onVerify, control: 'continue', icon: 'check-circle' }
        }
        if (isSelfieChoice) {
            return { text: tVerification('drawers.stepCta'), onClick: () => setChoiceOpen(true), control: 'continue' }
        }
        if (isProviderRejection) {
            const ctaKey = kycActionCtaKey(nextAction, reasonCode)
            return {
                text: isLoading ? tCommon('loading') : t(ctaKey),
                onClick: onVerify,
                control: 'continue',
                icon: ctaKey === 'initiate.ctaUploadDocument' ? 'upload-cloud' : undefined,
                testId: reasonCode === 'requirements_missing' ? 'kyc-supplement-cta' : undefined,
            }
        }
        return { text: tCommon('gotIt'), onClick: onClose, control: 'got_it' }
    }

    const cta = getCta()
    const tertiaryAction: { label: string; onClick: () => void; control: string } | undefined = activeWorkingRoute
        ? isSupplementInReview
            ? { label: tCommon('gotIt'), onClick: onClose, control: 'got_it' }
            : { label: tCommon('contactSupport'), onClick: onContactSupport ?? onClose, control: 'support' }
        : slow && !error
          ? // Never leave "Contact support" as the only action while a review is open, even on withdraw routes.
            { label: tCommon('gotIt'), onClick: onClose, control: 'got_it' }
          : undefined
    const onCta = () => {
        control.track(cta.control, 'tap')
        cta.onClick()
    }
    const back = onBack
        ? () => {
              control.track('back', 'tap')
              onBack()
          }
        : undefined
    const dismiss = () => {
        control.track('initiate_kyc', 'dismiss')
        onClose()
    }
    const privacyHelp = () => control.track('privacy_help', 'tap')

    if (cooldownActive) return null
    if (redirecting) return presentation === 'page' ? <Loading variant="mascot" /> : null

    // Outage outranks everything, including the region screen: whatever the
    // user's state, opening the SDK during a verification outage burns an
    // attempt against a wall. Same choke-point rationale as the region check
    // below — six gates share this modal, so the invariant lives here once.
    if (isKycDegraded) {
        return (
            <Drawer
                open={visible}
                onOpenChange={(isOpen) => {
                    if (!isOpen) dismiss()
                }}
            >
                <DrawerContent>
                    <div className="flex flex-col items-center gap-4 pt-1 pb-6 text-center">
                        <IconBubble icon="alert" color="yellow" />
                        <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                            <DrawerTitle>{t('degraded.title')}</DrawerTitle>
                            <DrawerDescription>{t('degraded.description')}</DrawerDescription>
                        </DrawerHeader>
                        <Button
                            variant="primary"
                            shadowSize="4"
                            className="mt-2 w-full justify-center"
                            onClick={() => {
                                control.track('notify_me', 'tap')
                                posthog.capture(ANALYTICS_EVENTS.KYC_DEGRADED_NOTIFY_REQUESTED)
                                // cohort tag: ops pushes to exactly these users when
                                // the flag flips back off
                                posthog.setPersonProperties({ kyc_down_notify_requested: true })
                                onClose()
                            }}
                        >
                            {t('degraded.notifyMe')}
                        </Button>
                        <div className="mt-2 flex justify-center">
                            <LinkButton
                                onClick={() => {
                                    control.track('got_it', 'tap')
                                    onClose()
                                }}
                            >
                                {tCommon('gotIt')}
                            </LinkButton>
                        </div>
                    </div>
                </DrawerContent>
            </Drawer>
        )
    }

    // Render the ONE definition of this screen rather than a second copy of it:
    // a local re-implementation could drift from the drawer/profile surface, and
    // "these two never disagree" is the property this whole change rests on.
    if (isRegionRestricted) {
        return <KycRegionRestrictedModal visible={visible} onClose={onClose} />
    }

    // The unlock offers lead into a fresh SDK run: Verify start, the steps
    // the check takes, the same screen a Smart Paperwork Verification user sees
    // (Slava, 2026-11-03; one intro everywhere, Kush 2026-11-18). Every other variant is an error/action state of its own.
    if (isUnlockOffer && !error && !isSupplementInReview && !slow) {
        // the account provider: bridge from the caller, manteca from the tax-id country
        const introProviderId =
            prepPath === 'extended' ? taxIdCountry && (taxIdCountry === 'AR' ? 'manteca-ar' : 'manteca-br') : providerId
        return (
            <IdentityCheckIntroScreen
                visible={visible}
                hasQuestions={prepPath === 'extended'}
                providerId={introProviderId}
                busy={isLoading}
                continueTestId={ctaTestId}
                source={source}
                onBack={presentation === 'page' ? (onBack ?? onClose) : onClose}
                onContinue={onVerify}
            />
        )
    }

    // Red for anything the user has to recover from (a rejection, a block, an
    // unavailable region), blue for the plain "start verification" offer — never
    // green, which the app reserves for a finished state.
    const isErrorState =
        !!error || isBlocked || isRestartIdentity || isProviderRejection || isRegionUnavailable || isBankUnavailable
    // A provider asking for a document is a step to take: the yellow ID icon, as on Home and the Card tab.
    const iconName = (
        isSupplementInReview ? 'clock' : isProviderRejection ? 'user-id' : isErrorState ? 'alert' : 'badge'
    ) as IconName
    const iconColor = isSupplementInReview || isProviderRejection ? 'yellow' : isErrorState ? 'red' : 'blue'
    const footer =
        isProviderRejection ||
        isBlocked ||
        isRestartIdentity ||
        isRegionUnavailable ||
        isBankUnavailable ? undefined : (
            <PeanutDoesntStoreAnyPersonalInformation className="w-full justify-center" onOpen={privacyHelp} />
        )

    if (presentation === 'page') {
        if (!visible) return null
        /*
         * On the happy path the screen title is the header and nothing repeats
         * it. Every other variant IS its title — "One more document needed",
         * "Verify with a different document" — and that belongs under the icon
         * where it can wrap; NavHeader truncates at the width between its two
         * side buttons.
         */
        const titleIsGeneric = resolvedVariant === 'default' && !error
        const headerTitle = navTitle ?? getTitle()
        if (isProviderRejection && !error)
            return (
                <PageStack>
                    <NavHeader title={navTitle ?? getTitle()} onPrev={back} />
                    <PageStack.Center>
                        <DocumentRequestState
                            title={getTitle()}
                            ctaIcon={cta.icon ?? null}
                            reason={getDescription()}
                            reasonTestId={descriptionTestId}
                            ctaLabel={cta.text}
                            onCta={cta.onClick}
                            ctaLoading={isLoading}
                            ctaTestId={cta.testId}
                            onContactSupport={slow || tertiaryAction ? undefined : onContactSupport}
                            secondaryAction={tertiaryAction}
                        />
                    </PageStack.Center>
                    {selfieChoice}
                </PageStack>
            )
        return (
            <PageStack>
                <NavHeader title={headerTitle} onPrev={back} />
                {/* NavHeader's title is a div, so without this the page has no
                    heading at all whenever the visible one is dropped. */}
                {titleIsGeneric && <h1 className="sr-only">{headerTitle}</h1>}
                <PageStack.Center>
                    <Card className="items-center gap-4 p-6 text-center">
                        <IconBubble icon={iconName} size="l" color={iconColor} />
                        {!titleIsGeneric && <h1 className="text-heading-s text-foreground-primary">{getTitle()}</h1>}
                        <div className="w-full text-body-s text-foreground-secondary" data-testid={descriptionTestId}>
                            {getDescription()}
                        </div>
                        <Button
                            variant="primary"
                            shadowSize="4"
                            onClick={onCta}
                            disabled={isLoading && !isBlocked}
                            className="h-11 w-full"
                            data-testid={cta.testId}
                            {...(cta.icon ? { icon: cta.icon } : {})}
                        >
                            {cta.text}
                        </Button>
                        {tertiaryAction && (
                            <div className="flex justify-center">
                                <LinkButton
                                    onClick={() => {
                                        control.track(tertiaryAction.control, 'tap')
                                        tertiaryAction.onClick()
                                    }}
                                >
                                    {tertiaryAction.label}
                                </LinkButton>
                            </div>
                        )}
                        {footer}
                    </Card>
                </PageStack.Center>
            </PageStack>
        )
    }

    // The modal was preventClose + a visible X: no accidental overlay dismissal,
    // one deliberate way out. The drawer keeps that contract — swipe / hardware
    // back / overlay all route through the same onClose the X called; there is
    // no stray-click path because vaul only dismisses on a deliberate gesture.
    // while verification is starting the drawer is locked, so a swipe cannot
    // drop the user out mid-request. blocked is exempt: its cta never starts
    // verification and stays enabled, so the lock would only take away the exit.
    const isDismissLocked = !!isLoading && !isBlocked
    return (
        <Drawer
            open={visible}
            dismissible={!isDismissLocked}
            onOpenChange={(isOpen) => {
                if (!isOpen && !isDismissLocked) dismiss()
            }}
        >
            <DrawerContent>
                <div className="flex flex-col items-center pt-1 pb-6 text-center">
                    {/* the head owns the M/12 beneath it; everything after keeps
                        the drawer's L/16 rhythm */}
                    <div className="mb-3 flex w-full flex-col items-center gap-4">
                        <IconBubble icon={iconName} color={iconColor} />
                        <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                            <DrawerTitle>{getTitle()}</DrawerTitle>
                        </DrawerHeader>
                    </div>
                    <div className="flex w-full flex-col items-center gap-4">
                        {/* body div, not DrawerDescription: the prep-checklist form nests block elements */}
                        <div className="w-full text-body-s text-foreground-secondary" data-testid={descriptionTestId}>
                            {getDescription()}
                        </div>
                        <Button
                            variant="primary"
                            shadowSize="4"
                            className="w-full justify-center"
                            disabled={isLoading && !isBlocked}
                            onClick={onCta}
                            data-testid={cta.testId}
                            {...(cta.icon ? { icon: cta.icon } : {})}
                        >
                            {cta.text}
                        </Button>
                        {tertiaryAction && (
                            <div className="mt-2 flex justify-center">
                                <LinkButton
                                    onClick={() => {
                                        control.track(tertiaryAction.control, 'tap')
                                        tertiaryAction.onClick()
                                    }}
                                >
                                    {tertiaryAction.label}
                                </LinkButton>
                            </div>
                        )}
                        {footer}
                    </div>
                </div>
                {selfieChoice}
            </DrawerContent>
        </Drawer>
    )
}
