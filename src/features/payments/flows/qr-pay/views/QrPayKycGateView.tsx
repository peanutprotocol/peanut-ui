'use client'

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
    const {
        kycGateState,
        sumsubFlow,
        startVerification,
        isUnlocking = false,
        unlockError,
        isQrUnlockRefused = false,
        isQrUnlockBlocked = false,
    } = gate
    const refused = isQrUnlockRefused
    const { identity, isTerminalFailure } = useIdentityVerification()
    const idCheck = idCheckGate(identity, isTerminalFailure)
    const requiresIdentity = kycGateState === QrKycState.REQUIRES_IDENTITY_VERIFICATION
    // The sent ID check is in review: the gate says so, and never sends the user to verify again (TASK-25514).
    const idInReview = requiresIdentity && idCheck === 'wait'
    const unlockOffered = requiresIdentity && !idInReview
    const isIdentityVerified = identity.status === 'verified'
    const redirecting = usePaperworkVerificationRedirect(
        unlockOffered && !refused && !isIdentityVerified,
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
                description={
                    refused
                        ? (unlockError ?? sumsubFlow.error ?? t('kyc.blockedDescription'))
                        : t('kyc.unlockDescription')
                }
                {...(methodIcon
                    ? {
                          tone: 'info' as const,
                          icon: <Image src={methodIcon} alt={t('paymentMethodAlt')} width={48} height={48} priority />,
                      }
                    : { concept: 'qrPay' as const })}
                ctas={[
                    {
                        text: refused
                            ? t('maintenance.goBack')
                            : idCheck === 'resume'
                              ? tCommon('continue')
                              : t('kyc.unlockCta'),
                        disabled: !refused && (isUnlocking || sumsubFlow.isLoading || isQrUnlockBlocked),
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
                        disabled: isUnlocking || sumsubFlow.isLoading || isQrUnlockBlocked,
                        onClick: () => startVerification(),
                        variant: 'primary',
                        shadowSize: '4',
                        icon: 'check-circle',
                    },
                ]}
                tertiaryCta={{ text: t('kyc.notNow'), onClick: onBack }}
            />
            <SumsubKycModals flow={sumsubFlow} />
        </PageStack>
    )
}
