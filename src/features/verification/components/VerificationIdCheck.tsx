'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { Section } from '@/components/0_Bruddle/Section'
import Card from '@/components/Global/Card'
import { KycStatusDrawer } from '@/components/Kyc/KycStatusDrawer'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { useOptionalAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { useIdentityRefusal } from '@/features/home/useIdentityRefusal'
import { StepTimeline, type StepTimelineRow } from '@/features/paperwork-verification/components/StepTimeline'
import {
    formatGateAmount,
    gatePaymentLeft,
    gateUsdLeft,
    isGatePaymentConfirming,
    kycGateMode,
    offersPayment,
} from '@/features/paperwork-verification/kycGate'
import { paperworkVerificationRestartPath } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { useIdentityCheckStart } from '@/features/paperwork-verification/useIdentityCheckStart'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { refusalLineKey } from '@/utils/identity-rejection.utils'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { ID_CHECK_STEPS, idCheckStage, nextIdCheckStep } from '../idCheckStage'
import { useIdCheckProgress } from '../useIdCheckProgress'
import { waitIsLate } from '../waitIsLate'

/**
 * The top of the Verification screen (spec 4.3): the ID check's notice while it waits or needs the
 * user, or the "ID check" card with its four steps before it is sent. A retake or another step opens
 * the identity status drawer Home opens, which picks the right restart for this identity.
 */
export function VerificationIdCheck() {
    const t = useTranslations('verification.screen')
    const tRoot = useTranslations()
    const router = useRouter()
    const auth = useOptionalAuth()
    const gate = auth?.user?.kycDepositGate
    const { identity, isTerminalFailure } = useIdentityVerification()
    const stage = idCheckStage(identity, isTerminalFailure)
    const progress = useIdCheckProgress(stage === 'not_started' || stage === 'part_way')
    const { setIsSupportModalOpen } = useModalsContext()
    const refusal = useIdentityRefusal()
    const kycFlow = useMultiPhaseKycFlow({})
    const identityCheck = useIdentityCheckStart(kycFlow, { source: 'payment_methods' })
    const [statusOpen, setStatusOpen] = useState(false)
    // keeps the drawer mounted while the verification it started runs
    const [keepStatusMounted, setKeepStatusMounted] = useState(false)
    const openStatus = () => setStatusOpen(true)

    const notice = () => {
        switch (stage) {
            case 'in_review':
                // a week after the documents were sent, the wait is late: offer support, as production did
                return waitIsLate(identity.submittedAt) ? (
                    <Callout
                        priority="info"
                        data-testid="verification-id-notice"
                        title={tRoot('verification.late.idCheck')}
                        ctas={[
                            { label: tRoot('verification.late.messageUs'), onClick: () => setIsSupportModalOpen(true) },
                        ]}
                    >
                        {tRoot('verification.late.body')}
                    </Callout>
                ) : (
                    <Callout priority="info" data-testid="verification-id-notice">
                        {t('inReview')}
                    </Callout>
                )
            case 'retake':
                return (
                    <Callout
                        priority="attention"
                        data-testid="verification-id-notice"
                        ctas={[{ label: tRoot('kyc.rejectActions.retry_selfie.cta'), onClick: openStatus }]}
                    >
                        {t('retake')}
                    </Callout>
                )
            case 'action_needed':
                return (
                    <Callout
                        priority="attention"
                        data-testid="verification-id-notice"
                        ctas={[{ label: tRoot('common.continue'), onClick: openStatus }]}
                    >
                        {tRoot('kyc.actionNeeded')}
                    </Callout>
                )
            case 'not_accepted':
                return (
                    <Callout
                        priority="error"
                        data-testid="verification-id-notice"
                        title={refusal.rejection.titleKey ? tRoot(refusal.rejection.titleKey as never) : undefined}
                        ctas={[{ label: tRoot('common.contactSupport'), onClick: refusal.contactSupport }]}
                    >
                        {tRoot(refusalLineKey(refusal.rejection, 'verification.screen.notAccepted') as never)}
                        {refusal.refundLine && ` ${refusal.refundLine}`}
                    </Callout>
                )
            case 'not_started':
            case 'part_way': {
                // Until the plan and questions are read, and when a read fails, no step is marked done or next: a
                // guess would claim a step. The start reads them again, so /verify still opens at the right step;
                // a failed read keeps the label the identity gives, as the "verify first" gates do (idCheckGate).
                const known = progress.read === 'read'
                const next = known
                    ? ID_CHECK_STEPS.indexOf(nextIdCheckStep(stage, progress.plan, progress.questions))
                    : -1
                const started = known ? next > 0 : stage === 'part_way'
                const gated = Boolean(gate?.required)
                const gateRow: StepTimelineRow | null =
                    gated && gate
                        ? {
                              key: 'kyc-gate',
                              label: isGatePaymentConfirming(gate)
                                  ? tRoot('home.gettingStarted.verifyIdentityPaymentConfirming')
                                  : offersPayment(gate.choice)
                                    ? tRoot('home.gettingStarted.verifyIdentityUnlockFirst')
                                    : kycGateMode(gate) === 'payment'
                                      ? tRoot('kyc.paperworkVerification.steps.payGateFee', {
                                            amount: formatGateAmount(gate, gatePaymentLeft(gate)),
                                        })
                                      : tRoot('kyc.paperworkVerification.steps.addGateDeposit', {
                                            amount: formatGateAmount(gate, gateUsdLeft(gate)),
                                        }),
                              state: 'current',
                          }
                        : null
                const residenceDeclared = Boolean(
                    auth?.user?.residence?.verified?.country?.trim() || auth?.user?.residence?.declared?.country?.trim()
                )
                const rows: StepTimelineRow[] = [
                    ...(gateRow ? [gateRow] : []),
                    ...ID_CHECK_STEPS.map((key, index) => ({
                        key,
                        label: tRoot(`kyc.paperworkVerification.steps.${key}`),
                        state: gated
                            ? key === 'residence' && (residenceDeclared || index < next)
                                ? ('done' as const)
                                : ('next' as const)
                            : index < next
                              ? ('done' as const)
                              : index === next
                                ? ('current' as const)
                                : ('next' as const),
                    })),
                ]
                const loading = progress.read === 'loading'
                return (
                    <Section title={t('idCheckTitle')}>
                        <Card position="solo" className="flex flex-col gap-4 p-4" data-testid="verification-id-check">
                            <StepTimeline rows={rows} doneLabel={tRoot('kyc.paperworkVerification.steps.done')} />
                            <Button
                                variant="primary"
                                className="w-full"
                                loading={loading}
                                disabled={loading}
                                aria-label={loading ? tRoot('loadingStates.loading') : undefined}
                                onClick={() => void identityCheck.start()}
                            >
                                {loading ? null : started ? tRoot('common.continue') : t('start')}
                            </Button>
                        </Card>
                    </Section>
                )
            }
            case 'verified':
                return identity.restartPending ? (
                    <Callout
                        priority="attention"
                        data-testid="verification-id-notice"
                        ctas={[
                            {
                                label: tRoot('common.continue'),
                                onClick: () => {
                                    if (identity.oneShot) router.push(paperworkVerificationRestartPath())
                                    else void kycFlow.handleRestartIdentity()
                                },
                            },
                        ]}
                    >
                        {t('restartPending')}
                    </Callout>
                ) : null
            default:
                return null
        }
    }

    return (
        <>
            {notice()}
            {identityCheck.modals}
            <SumsubKycModals flow={kycFlow} />
            {(statusOpen || keepStatusMounted) && (
                <KycStatusDrawer
                    isOpen={statusOpen}
                    onClose={() => setStatusOpen(false)}
                    onKeepMounted={setKeepStatusMounted}
                />
            )}
        </>
    )
}
