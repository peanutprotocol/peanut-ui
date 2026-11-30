'use client'

import PendingVerificationTasks from '@/components/Home/PendingVerificationTasks'
import { IdentityTaskCard } from '@/features/home/components/IdentityTaskCard'
import { PostalStepCard } from '@/features/home/components/PostalStepCard'
import { accountStepCard, postalStepCard, type HomeAccount } from '@/features/home/homeVerification'
import { useAccountStep } from '@/features/home/useAccountStep'
import { accountStepDetailsHref } from '@/features/home/verificationLinks'
import { UNKNOWN_REPORT } from '@/features/kyc-features/report'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useVerification } from '@/hooks/useVerification'
import { useTranslations } from 'next-intl'
import { useAttentionOptional } from '../../AttentionProvider'
import type { ZoneSurfaceProps } from '../../types'

/**
 * Home's verification card after onboarding (TASK-25133, spec 6.2): the ID check's card first, then the
 * postal code card, else the due tasks, with a bank document request in the account's words. The tasks
 * keep their per-task dismissal fingerprints.
 */
export default function VerificationDueSurface(_: ZoneSurfaceProps) {
    const t = useTranslations('home.verification')
    const tRoot = useTranslations()
    const identityCard = useAttentionOptional()?.state.homeIdentityCard
    const { capabilities } = useCapabilities()
    const { identityVerified: isVerified } = useVerification()
    const report = capabilities.features ?? UNKNOWN_REPORT
    const postalAccount = postalStepCard({ report, identityVerified: isVerified })
    if (identityCard) return <IdentityTaskCard kind={identityCard} />
    if (postalAccount) return <PostalStepSurface account={postalAccount} />
    const step = accountStepCard({ report, identityVerified: isVerified })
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

/** The postal code card with the account step that opens the correction; mounted only while it shows. */
function PostalStepSurface({ account }: { account: HomeAccount }) {
    const accountStep = useAccountStep(true)
    return (
        <>
            <PostalStepCard account={account} onCorrect={() => accountStep.start(account.currency)} />
            {accountStep.modals}
        </>
    )
}
