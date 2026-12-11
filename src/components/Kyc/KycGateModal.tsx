'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { useKycDegraded } from '@/hooks/useKycDegraded'
import { reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { ADDITIONAL_VERIFICATION_ROUTE, IDENTITY_DOCUMENT_MISSING_CODE } from '@/constants/kyc.consts'
import { type IconName } from '@/components/Global/Icons/Icon'
import NavHeader from '@/components/Global/NavHeader'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Card } from '@/components/0_Bruddle/Card'
import { DocumentRequestState } from '@/components/Kyc/DocumentRequestState'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { KycRegionRestrictedModal } from '@/components/Kyc/modals/KycRegionRestrictedModal'
import { KycDegradedModal } from '@/components/Kyc/KycDegradedModal'
import { useRegionRestrictedCta } from '@/components/Kyc/KycRegionRestrictedContent'
import { useResidenceRestrictions } from '@/hooks/useResidenceRestrictions'
import type { NextAction } from '@/types/capabilities'
import { kycActionCtaKey, kycActionTitleKey } from '@/utils/kyc-action-copy.utils'
import { offersBridgeSelfie } from '@/utils/bridge-tasks.utils'
import { BridgeSelfieChoiceDrawer } from '@/components/Kyc/BridgeSelfieChoiceDrawer'
import { isBridgeProcessingSlow } from '@/utils/kyc-processing.utils'
import Loading from '@/components/Global/Loading'
import {
    entryFeature,
    paperworkVerificationFeaturePath,
    type PaperworkVerificationEntry,
} from '@/features/paperwork-verification/paperworkVerificationEntry'
import { usePaperworkVerificationRedirect } from '@/features/paperwork-verification/usePaperworkVerificationRedirect'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import type { VerifySource } from '@/features/paperwork-verification/verifySource'
import { useWorkingAddMoneyRoute } from '@/features/add-money/useWorkingAddMoneyRoute'

/** Only add-money entry points may offer an alternate add-money route when a bank rail is blocked or waiting. */
const ADD_MONEY_WORKING_ROUTE_SOURCES: ReadonlySet<VerifySource> = new Set(['unlock_payments'])

export type KycGateVariant =
    | 'default'
    | 'provider_rejection'
    | 'blocked'
    | 'restart_identity'
    | 'cross_region'
    | 'country_payments'
    | 'region-unavailable'
    | 'bank-unavailable'

interface KycGateModalProps {
    visible: boolean
    onClose: () => void
    onVerify: () => void
    onContactSupport?: () => void
    isLoading?: boolean
    /** error message from a failed action or resubmit attempt */
    error?: string | null
    variant?: KycGateVariant
    providerMessage?: string
    reasonCode?: string
    nextAction?: NextAction
    nextActions?: readonly NextAction[]
    pendingSince?: string
    presentation?: 'modal' | 'page'
    onBack?: () => void
    navTitle?: string
    /**
     * Entry context for Smart Paperwork Verification (/verify or /verify?feature=...).
     * Any unlock offer (`default`, `cross_region`, `country_payments`) routes straight
     * through `/verify` rather than opening legacy KYC initiation.
     */
    verifyEntry?: PaperworkVerificationEntry
    source?: VerifySource
    ctaTestId?: string
}

/**
 * Provider gate remediation modal/page for bank and local-ramp flows:
 *   - `provider_rejection` → "One more document needed" / Bridge selfie choice / hosted check / in-review
 *   - `blocked`            → "We couldn't unlock this — contact support"
 *   - `restart_identity`   → "Verify with a different document" (routes to /verify?step=id&restart=1)
 *   - `region-unavailable` → UK regulation notice
 *   - `bank-unavailable`   → Residence not onboarded by bank providers
 *   - unlock offers        → redirects to /verify (or /verify?feature=...) via usePaperworkVerificationRedirect
 *
 * Centralizes verification outage, region-restricted, and bank-unavailable short-circuits.
 */
export const KycGateModal = ({
    visible,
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
    presentation = 'modal',
    onBack,
    navTitle,
    verifyEntry,
    source = 'unlock_payments',
    ctaTestId,
}: KycGateModalProps) => {
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    const tIdentity = useTranslations('identity')
    const tHome = useTranslations('home')
    const tVerification = useTranslations('verification')
    const tRoot = useTranslations()
    const { isRegionRestricted } = useIdentityVerification()
    const isKycDegraded = useKycDegraded()
    const { banking: isBankRestricted } = useResidenceRestrictions()
    const slow = isBridgeProcessingSlow(reasonCode, pendingSince)
    const reasonKey = slow ? 'reasons.bridge_processing_slow' : reasonCodeKey(reasonCode)
    const resolvedProviderMessage = reasonKey ? tIdentity(reasonKey) : providerMessage
    const isSupplementInReview = reasonCode === 'requirements_in_review'
    const descriptionTestId = isSupplementInReview ? 'kyc-supplement-in-review' : undefined
    const isRegionUnavailable = variant === 'region-unavailable'
    const resolvedVariant: KycGateVariant = isBankRestricted && !isRegionUnavailable ? 'bank-unavailable' : variant
    const isBankUnavailable = resolvedVariant === 'bank-unavailable'
    const isMantecaSupportOnly =
        reasonCode === 'manteca_action_expired' || reasonCode === 'manteca_action_correction_required'
    const isProviderRejection = resolvedVariant === 'provider_rejection' && !isMantecaSupportOnly
    const isBlocked =
        resolvedVariant === 'blocked' || (resolvedVariant === 'provider_rejection' && isMantecaSupportOnly)
    const isRestartIdentity = resolvedVariant === 'restart_identity'
    const isDocumentMissing = isRestartIdentity && reasonCode === IDENTITY_DOCUMENT_MISSING_CODE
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
    const controlFlow = isProviderRejection ? 'kyc_provider_request' : 'kyc_legacy'
    const control = useKycControl(
        isKycDegraded ? 'outage' : isProviderRejection ? 'provider-request' : 'initiate-kyc',
        controlFlow
    )
    const isUnlockOffer = resolvedVariant === 'default' || isCrossRegion || isCountryPayments
    const isUnlockRecovery = isUnlockOffer && !error && !isSupplementInReview && !slow
    const recoveryFeature = verifyEntry ? (verifyEntry.feature ?? entryFeature(verifyEntry)) : null
    const recoveryTarget =
        recoveryFeature && recoveryFeature !== 'qr' ? paperworkVerificationFeaturePath(recoveryFeature) : '/verify'
    const redirecting = usePaperworkVerificationRedirect(
        visible && isUnlockOffer && !isKycDegraded && !isRegionRestricted && !error,
        verifyEntry,
        source,
        presentation === 'page'
    )

    const getTitle = () => {
        if (error) return tCommon('somethingWentWrong')
        if (isRegionUnavailable) return t('initiate.titleRegionUnavailable')
        if (isBankUnavailable) return t('initiate.titleBankUnavailable')
        if (isSupplementInReview || slow) return t('processingTitle')
        if (isBlocked || isUnlockRecovery) return t('initiate.titleBlocked')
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
        if (isBlocked || isUnlockRecovery) return resolvedProviderMessage || t('initiate.descriptionBlocked')
        if (isRestartIdentity) return resolvedProviderMessage || t('initiate.descriptionRestartIdentity')
        if (isProviderRejection) return resolvedProviderMessage || t('initiate.descriptionProviderRejection')
        return resolvedProviderMessage
    }

    const getCta = (): { text: string; onClick: () => void; control: string; icon?: IconName; testId?: string } => {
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
        if (isUnlockRecovery) {
            return {
                text: tCommon('continue'),
                onClick: () => {
                    if (presentation === 'modal') onClose()
                    router.push(recoveryTarget)
                },
                control: 'continue',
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
          ? { label: tCommon('gotIt'), onClick: onClose, control: 'got_it' }
          : isUnlockRecovery
            ? onContactSupport
                ? {
                      label: tCommon('contactSupport'),
                      onClick: () => {
                          if (presentation === 'modal') onClose()
                          onContactSupport()
                      },
                      control: 'support',
                  }
                : presentation === 'page'
                  ? { label: tCommon('gotIt'), onClick: onClose, control: 'got_it' }
                  : undefined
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

    if (redirecting) return presentation === 'page' ? <Loading variant="mascot" /> : null

    if (isKycDegraded) {
        return <KycDegradedModal visible={visible} onClose={onClose} controlFlow={controlFlow} />
    }

    if (isRegionRestricted) {
        return <KycRegionRestrictedModal visible={visible} onClose={onClose} />
    }

    if (!visible) return null

    const isErrorState =
        !!error || isBlocked || isRestartIdentity || isProviderRejection || isRegionUnavailable || isBankUnavailable
    const iconName = (
        isSupplementInReview
            ? 'clock'
            : isProviderRejection
              ? 'user-id'
              : isErrorState || isUnlockRecovery
                ? 'alert'
                : 'badge'
    ) as IconName
    const iconColor =
        isSupplementInReview || isProviderRejection || isUnlockRecovery ? 'yellow' : isErrorState ? 'red' : 'blue'

    if (presentation === 'page') {
        if (!visible) return null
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
                            ctaTestId={ctaTestId ?? cta.testId}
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
                <PageStack.Center>
                    <Card className="items-center gap-4 p-6 text-center">
                        <IconBubble icon={iconName} size="l" color={iconColor} />
                        <h1 className="text-heading-s text-foreground-primary">{getTitle()}</h1>
                        <div className="w-full text-body-s text-foreground-secondary" data-testid={descriptionTestId}>
                            {getDescription()}
                        </div>
                        <Button
                            variant="primary"
                            shadowSize="4"
                            onClick={onCta}
                            disabled={isLoading && !isBlocked}
                            className="h-11 w-full"
                            data-testid={ctaTestId ?? cta.testId}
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
                    </Card>
                </PageStack.Center>
            </PageStack>
        )
    }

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
                    <div className="mb-3 flex w-full flex-col items-center gap-4">
                        <IconBubble icon={iconName} color={iconColor} />
                        <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                            <DrawerTitle>{getTitle()}</DrawerTitle>
                        </DrawerHeader>
                    </div>
                    <div className="flex w-full flex-col items-center gap-4">
                        <div className="w-full text-body-s text-foreground-secondary" data-testid={descriptionTestId}>
                            {getDescription()}
                        </div>
                        <Button
                            variant="primary"
                            shadowSize="4"
                            className="w-full justify-center"
                            disabled={isLoading && !isBlocked}
                            onClick={onCta}
                            data-testid={ctaTestId ?? cta.testId}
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
                    </div>
                </div>
                {selfieChoice}
            </DrawerContent>
        </Drawer>
    )
}
