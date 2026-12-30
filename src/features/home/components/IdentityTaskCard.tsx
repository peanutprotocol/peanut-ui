'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import Card from '@/components/Global/Card'
import { KycStatusDrawer } from '@/components/Kyc/KycStatusDrawer'
import type { IdentityCard } from '@/features/home/homeVerification'
import { useIdentityRefusal } from '@/features/home/useIdentityRefusal'
import { refusalLineKey } from '@/utils/identity-rejection.utils'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

/**
 * The ID check's card on Home after onboarding (TASK-25133, spec 6.2 rule 2): the selfie retake opens
 * today's step (the identity status, which starts the retake), the final refusal opens support.
 */
export function IdentityTaskCard({ kind }: { kind: IdentityCard }) {
    const t = useTranslations('home.verification')
    const tRoot = useTranslations()
    const { rejection, refundLine, contactSupport } = useIdentityRefusal()
    const [isStatusOpen, setIsStatusOpen] = useState(false)
    // keeps the drawer mounted while the retake it started runs
    const [keepStatusMounted, setKeepStatusMounted] = useState(false)
    const retake = kind === 'selfie_retake'

    return (
        <Card position="solo" className="p-0" data-testid={`home-identity-${kind}`}>
            <div className="flex flex-col items-center justify-center gap-3 px-4 py-6">
                <IconBubble icon={retake ? 'user-id' : 'ban'} color={retake ? 'yellow' : 'red'} />
                <div className="w-full text-center">
                    <div className="text-heading-card">
                        {retake
                            ? tRoot('home.gettingStarted.selfieRetake')
                            : tRoot((rejection.titleKey ?? 'home.verification.documentsRefusedTitle') as never)}
                    </div>
                    <div className="text-body-s text-foreground-secondary">
                        {retake
                            ? t('selfieRetakeBody')
                            : tRoot(refusalLineKey(rejection, 'home.verification.documentsRefusedBody') as never)}
                    </div>
                    {!retake && refundLine && <div className="text-body-s text-foreground-secondary">{refundLine}</div>}
                </div>
                <Button
                    variant="primary"
                    shadowSize="4"
                    className="mt-2 w-full"
                    onClick={retake ? () => setIsStatusOpen(true) : contactSupport}
                >
                    {retake ? tRoot('kyc.rejectActions.retry_selfie.cta') : tRoot('common.contactSupport')}
                </Button>
            </div>
            {(isStatusOpen || keepStatusMounted) && (
                <KycStatusDrawer
                    isOpen={isStatusOpen}
                    onClose={() => setIsStatusOpen(false)}
                    onKeepMounted={setKeepStatusMounted}
                />
            )}
        </Card>
    )
}
