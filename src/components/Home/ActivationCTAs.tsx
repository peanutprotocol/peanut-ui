'use client'

import { CAROUSEL_CLOSE_BUTTON_POSITION } from '@/constants/carousel.consts'
import { twMerge } from '@/utils/tw'
import { Button } from '@/components/0_Bruddle/Button'
import { type OnboardingState } from '@/utils/activation-step.utils'
import { type IconName } from '@/components/Global/Icons/Icon'
import { useRouter } from 'next/navigation'
import { IconBubble, type IconBubbleColor } from '@/components/0_Bruddle/IconBubble'
import Card from '../Global/Card'
import { useEffect, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import GettingStartedChecklist, { type ChecklistVerification } from '@/components/Home/GettingStartedChecklist'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useVerification } from '@/hooks/useVerification'
import { REGION_RESTRICTED_CTA_HREF } from '@/components/Kyc/KycRegionRestrictedContent'
import { useAuth } from '@/context/authContext'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { VERIFIED_PAGE_PATH } from '@/features/add-money/verified/verifiedRows'
import { useBlockedCard } from '@/hooks/useBlockedCard'
import { useCapabilities } from '@/hooks/useCapabilities'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { useIdentityCheckStart } from '@/features/paperwork-verification/useIdentityCheckStart'
import { UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { signupIntentsOf } from '@/features/kyc-features/reportFields'
import { addMoneyRow, firstPaymentCardWord, idCheckRow, postalStepCard } from '@/features/home/homeVerification'
import { useOpenBankAccounts } from '@/features/home/useOpenBankAccounts'
import { PostalStepCard } from '@/features/home/components/PostalStepCard'
import { useAccountStep } from '@/features/home/useAccountStep'
import { useIdentityRefusal } from '@/features/home/useIdentityRefusal'
import { refusalLineKey } from '@/utils/identity-rejection.utils'

interface ActivationCTAsProps {
    onboarding: OnboardingState
    showWelcome?: boolean
    /** false draws the checklist even while the ID check closes it: the attention manager picked the list over the card */
    showBlockedCard?: boolean
    /** hides a blocked card by its dismissal key (Home owns the stored choice) */
    onHideBlockedCard?: (ctaId: string) => void
}

interface StepConfig {
    /** a product concept's step spreads CONCEPT_ICONS; verification and account steps are blue (TASK-22761) */
    bubble: { icon: IconName; color: IconBubbleColor }
    title: string
    description: string
    ctaLabel: string
}

/**
 * The Home slot before the first payment: the getting-started checklist, which carries every
 * verification state on the row of its step (TASK-25133, spec 6.1), or the one card that replaces it
 * when the ID check closes it: a refused residence, or documents that were not accepted.
 */
export default function ActivationCTAs({
    onboarding,
    showWelcome = true,
    showBlockedCard = true,
    onHideBlockedCard,
}: ActivationCTAsProps) {
    const tGettingStarted = useTranslations('home.gettingStarted')
    const tCommon = useTranslations('common')
    const tRegion = useTranslations('kyc.regionRestricted')
    const tRoot = useTranslations()
    const router = useRouter()
    const { user } = useAuth()
    const { isRegionRestricted, isTerminalFailure, identity } = useIdentityVerification()
    const { identityVerified: isVerified } = useVerification()
    const { capabilities } = useCapabilities()
    const { blockedCard, hasIdentityFailure } = useBlockedCard(onboarding)

    const { rejection, refundLine, contactSupport } = useIdentityRefusal()

    // A check started here is self-started: its approval ends on the verified page (actions such as the
    // document re-upload are not, and keep their modals).
    const kycFlow = useMultiPhaseKycFlow({ onIdentityVerified: () => router.push(VERIFIED_PAGE_PATH) })
    // The checklist's Verify row: the same start the sign-up Verify start offers.
    const identityCheck = useIdentityCheckStart(kycFlow)

    const openBankAccounts = useOpenBankAccounts(isVerified && !onboarding.addMoneyDone)
    const verification = useMemo((): ChecklistVerification => {
        const report = capabilities.features ?? UNKNOWN_REPORT
        const intents = signupIntentsOf(user)
        return {
            idRow: idCheckRow({ verify: onboarding.verify, identity, isTerminalFailure }),
            addMoney: addMoneyRow({ report, intents, identityVerified: isVerified, openBankAccounts }),
            cardWord: firstPaymentCardWord({ report, intents, identityVerified: isVerified }),
        }
    }, [capabilities.features, user, onboarding.verify, identity, isTerminalFailure, isVerified, openBankAccounts])
    const postalAccount = useMemo(
        () => postalStepCard({ report: capabilities.features ?? UNKNOWN_REPORT, identityVerified: isVerified }),
        [capabilities.features, isVerified]
    )
    const accountStep = useAccountStep(
        !!postalAccount || (verification.addMoney.kind === 'account' && verification.addMoney.word === 'action_needed')
    )

    // Each onboarding step is reported once per session, not on every Home visit.
    const userId = user?.user?.userId
    useEffect(() => {
        const step = onboarding.step
        if (step === 'completed' || !userId) return
        const key = `peanut_activation_step_viewed:${userId}:${step}`
        try {
            if (sessionStorage.getItem(key)) return
            sessionStorage.setItem(key, '1')
        } catch {}
        posthog.capture(ANALYTICS_EVENTS.ACTIVATION_STEP_VIEWED, { step })
    }, [onboarding.step, userId])

    const step: StepConfig | null = useMemo(() => {
        // Highest precedence: a region-restricted user can never pass "Verify
        // identity", so the list would nag them indefinitely. Replace it with
        // the explanation and point them at what still works.
        if (isRegionRestricted) {
            return {
                bubble: { icon: 'globe-lock', color: 'blue' },
                title: tRegion('title'),
                description: tRegion('homeDescription'),
                ctaLabel: tRegion('cta'),
            }
        }
        // The ID check ended on a final decision: nothing on the list can
        // finish, so the one honest step is support (a person can review a
        // misclassification). Region refusals are handled above.
        if (hasIdentityFailure) {
            return {
                bubble: { icon: 'globe-lock', color: 'blue' },
                title: tRoot((rejection.titleKey ?? 'home.verification.documentsRefusedTitle') as never),
                description: [
                    tRoot(refusalLineKey(rejection, 'home.verification.documentsRefusedBody') as never),
                    refundLine,
                ]
                    .filter(Boolean)
                    .join(' '),
                ctaLabel: tCommon('contactSupport'),
            }
        }
        return null
    }, [hasIdentityFailure, isRegionRestricted, rejection, refundLine, tRegion, tRoot, tCommon])

    if (onboarding.step === 'completed' && (!step || !showBlockedCard)) return null

    // A fully restricted residence (no bank rails, no card) still gets the
    // list: QR pay is open to every verified user wherever they live (Hugo,
    // 2026-09-26), so its Verify row starts the QR ID check.
    if (!step || !showBlockedCard)
        return (
            <>
                {/* above the list: once money arrives its Add money row is done and no longer opens the step */}
                {postalAccount && (
                    <PostalStepCard
                        account={postalAccount}
                        onCorrect={() => accountStep.start(postalAccount.currency)}
                    />
                )}
                <GettingStartedChecklist
                    onboarding={onboarding}
                    showWelcome={showWelcome}
                    onStartIdentityCheck={() => void identityCheck.start()}
                    signupPaymentChannel={user?.signupPreferences?.paymentChannel}
                    verification={verification}
                    onAccountStep={accountStep.start}
                    refusalTitleKey={rejection.titleKey}
                />
                {identityCheck.modals}
                {accountStep.modals}
                <SumsubKycModals flow={kycFlow} />
            </>
        )

    return (
        <Card position="solo" className="relative p-0">
            {blockedCard && onHideBlockedCard && (
                // The same close as the Home carousel cards; support stays in Profile → Accounts.
                <Button
                    variant="ghost"
                    icon="cancel"
                    iconSize={16}
                    aria-label={tGettingStarted('hide')}
                    onClick={() => {
                        posthog.capture(ANALYTICS_EVENTS.HOME_BLOCKED_CARD_HIDDEN, {
                            card_kind: blockedCard.kind,
                            reason_code: blockedCard.reasonCode,
                        })
                        onHideBlockedCard(blockedCard.ctaId)
                    }}
                    className={twMerge(CAROUSEL_CLOSE_BUTTON_POSITION, 'z-10 size-6 p-0 after:absolute after:-inset-4')}
                    data-testid="blocked-card-hide"
                />
            )}
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-6">
                <IconBubble {...step.bubble} />
                <div className="w-full text-center">
                    <div className="text-heading-card">{step.title}</div>
                    <div className="text-body-s text-foreground-secondary">{step.description}</div>
                </div>
                <Button
                    variant="primary"
                    shadowSize="4"
                    className="mt-2 w-full"
                    onClick={() => {
                        // The region card's CTA only navigates: never support, never a new ID check.
                        if (isRegionRestricted) router.push(REGION_RESTRICTED_CTA_HREF)
                        else contactSupport()
                    }}
                >
                    {step.ctaLabel}
                </Button>
            </div>
            <SumsubKycModals flow={kycFlow} />
        </Card>
    )
}
