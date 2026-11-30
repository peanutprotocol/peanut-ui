'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import NavHeader from '@/components/Global/NavHeader'
import ActionModal from '@/components/Global/ActionModal'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { KycRegionRestrictedModal } from '@/components/Kyc/modals/KycRegionRestrictedModal'
import { PeanutDoesntStoreAnyPersonalInformation } from '@/components/Kyc/PeanutDoesntStoreAnyPersonalInformation'
import { QrKycState } from '@/constants/kyc.consts'
import { useQrPayFlow } from '../QrPayFlowContext'
import { usePaperworkVerificationRedirect } from '@/features/paperwork-verification/usePaperworkVerificationRedirect'
import { idCheckGate } from '@/features/verification/idCheckStage'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { currentReverificationDestination } from '@/utils/kyc-reverification'

// KYC screens come before any error screens - user needs to verify first.
export function QrPayKycGateView() {
    const t = useAppTranslations('qrPay')
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const tRoot = useTranslations()
    const { gate, methodIcon, onBack } = useQrPayFlow()
    const { kycGateState, sumsubFlow, startVerification } = gate
    const refused = sumsubFlow.isQrUnlockRefused
    // A restart cooldown replaces the unlock prompt: the cooldown modal (from
    // SumsubKycModals below) is the one actionable surface, and dismissing it
    // leaves the flow rather than re-offering a verification that cannot start.
    const [kycPromptDismissed, setKycPromptDismissed] = useState(false)
    const { identity, isTerminalFailure } = useIdentityVerification()
    const idCheck = idCheckGate(identity, isTerminalFailure)
    const requiresIdentity =
        !kycPromptDismissed && !sumsubFlow.errorCooldown && kycGateState === QrKycState.REQUIRES_IDENTITY_VERIFICATION
    // The sent ID check is in review: the gate says so, and never sends the user to verify again (TASK-25514).
    const idInReview = requiresIdentity && idCheck === 'wait'
    const unlockOffered = requiresIdentity && !idInReview
    // a Smart Paperwork Verification user starts on /verify, never on this offer.
    // this view is the whole page, so it replaces itself (TASK-25011). The check ends back on this scan, as
    // "Add $X" returns to it (ui#4339): the scan lives in this URL, and the remount shows the form again for a tap
    const redirecting = usePaperworkVerificationRedirect(
        unlockOffered && !refused,
        { feature: 'qr' },
        undefined,
        true,
        currentReverificationDestination
    )

    return (
        <PageStack>
            <NavHeader title={tNav('pay')} />
            <ActionModal
                visible={refused || (unlockOffered && !redirecting)}
                onClose={onBack}
                title={t(refused ? 'kyc.blockedTitle' : 'kyc.unlockTitle')}
                description={refused ? (sumsubFlow.error ?? t('kyc.blockedDescription')) : t('kyc.unlockDescription')}
                // the payment method's brand mark when known, else the QR pay concept (pink)
                {...(methodIcon
                    ? {
                          tone: 'info' as const,
                          icon: <Image src={methodIcon} alt={t('paymentMethodAlt')} width={48} height={48} priority />,
                      }
                    : { concept: 'qrPay' as const })}
                ctas={[
                    {
                        // a check left part way continues on the same start, which picks it up where it stopped
                        text: refused
                            ? t('maintenance.goBack')
                            : idCheck === 'resume'
                              ? tCommon('continue')
                              : t('kyc.unlockCta'),
                        disabled: !refused && (sumsubFlow.isLoading || sumsubFlow.isQrUnlockBlocked),
                        onClick: refused ? onBack : startVerification,
                        variant: 'primary',
                        shadowSize: '4',
                        icon: 'check-circle',
                    },
                ]}
                footer={refused ? undefined : <PeanutDoesntStoreAnyPersonalInformation />}
            />
            <ActionModal
                visible={!refused && idInReview}
                onClose={onBack}
                title={tRoot('home.gettingStarted.documentsInReview')}
                description={tRoot('kyc.processingStatusValue')}
                tone="attention"
                icon="clock"
                ctas={[{ text: tCommon('gotIt'), onClick: onBack, variant: 'primary', shadowSize: '4' }]}
            />
            {/* Re-uploading cannot change a jurisdictional refusal, so this
                surface owes the same one honest ending the drawer and
                InitiateKycModal give — never the unlock offer above. */}
            <KycRegionRestrictedModal visible={kycGateState === QrKycState.REGION_RESTRICTED} onClose={onBack} />
            <ActionModal
                visible={!refused && kycGateState === QrKycState.IDENTITY_VERIFICATION_IN_PROGRESS}
                onClose={onBack}
                title={t('kyc.inProgressTitle')}
                description={t('kyc.inProgressDescription')}
                tone="attention"
                icon="shield"
                ctas={[
                    {
                        text: tCommon('continue'),
                        disabled: sumsubFlow.isLoading || sumsubFlow.isQrUnlockBlocked,
                        onClick: () => startVerification(),
                        variant: 'primary',
                        shadowSize: '4',
                        icon: 'check-circle',
                    },
                ]}
                tertiaryCta={{ text: t('kyc.notNow'), onClick: onBack }}
            />
            <SumsubKycModals
                flow={sumsubFlow}
                onCooldownClose={() => {
                    setKycPromptDismissed(true)
                    onBack()
                }}
            />
        </PageStack>
    )
}
