'use client'

import PendingVerificationTasks from '@/components/Home/PendingVerificationTasks'
import { IdentityTaskCard } from '@/features/home/components/IdentityTaskCard'
import { accountStepCard } from '@/features/home/homeVerification'
import { accountStepDetailsHref } from '@/features/home/verificationLinks'
import { UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useTranslations } from 'next-intl'
import { useAttentionOptional } from '../../AttentionProvider'
import type { ZoneSurfaceProps } from '../../types'

/**
 * Home's verification card after onboarding (TASK-25133, spec 6.2): the ID check's card first, else
 * the due tasks, with a bank document request in the account's words. The tasks keep their per-task
 * dismissal fingerprints.
 */
export default function VerificationDueSurface(_: ZoneSurfaceProps) {
    const t = useTranslations('home.verification')
    const tRoot = useTranslations()
    const identityCard = useAttentionOptional()?.state.homeIdentityCard
    const { capabilities } = useCapabilities()
    const { isVerified } = useIdentityVerification()
    if (identityCard) return <IdentityTaskCard kind={identityCard} />
    const step = accountStepCard({ report: capabilities.features ?? UNKNOWN_REPORT, identityVerified: isVerified })
    return (
        <PendingVerificationTasks
            placement="home"
            accountStep={
                step && !step.account.transfer
                    ? {
                          description: step.addressStep
                              ? t('proofOfAddressFor', { currency: step.account.currency })
                              : tRoot('verification.drawers.stepBody'),
                          cta: step.addressStep
                              ? tRoot('kyc.supplement.proofOfAddressTitle')
                              : tRoot('verification.drawers.stepCta'),
                          detailsLabel: t('seeDetails'),
                          detailsHref: accountStepDetailsHref(step),
                      }
                    : null
            }
        />
    )
}
