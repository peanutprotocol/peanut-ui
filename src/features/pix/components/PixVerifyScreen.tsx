'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import NavHeader from '@/components/Global/NavHeader'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { useIdCheckGate } from '@/features/verification/useIdCheckGate'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { currentReverificationDestination } from '@/utils/kyc-reverification'

/**
 * Pix needs the identity check first. The screen offers what the Manteca QR gate offers for where the check
 * stands (TASK-25514): Verify for a check never begun, Continue for one left part way or sent back, and
 * "Documents in review" with no button to verify while the sent check is reviewed. The check ends back on
 * this page's URL, so a scanned Pix QR payment is waiting when it ends (Release 171 review round 2). Back
 * from /verify returns here, never into a redirect: nothing opens /verify without a tap.
 */
export function PixVerifyScreen({ title, onBack }: { title: string; onBack: () => void }) {
    const t = useTranslations('pix.setup')
    const tRoot = useTranslations()
    const tCommon = useTranslations('common')
    const kycFlow = useMultiPhaseKycFlow({})
    const idCheck = useIdCheckGate(kycFlow, 'unlock_payments', currentReverificationDestination)
    const inReview = idCheck.gate === 'wait'
    return (
        <PageStack>
            <NavHeader title={title} onPrev={onBack} />
            <PageStack.Center>
                <div className="flex flex-col items-center gap-4 text-center">
                    <IconBubble {...CONCEPT_ICONS.verification} size="l" />
                    {inReview ? (
                        <TitleBlock
                            align="center"
                            title={tRoot('home.gettingStarted.documentsInReview')}
                            description={tRoot('kyc.processingStatusValue')}
                        />
                    ) : (
                        <TitleBlock align="center" title={t('title')} />
                    )}
                </div>
                {inReview ? (
                    <Button variant="primary" className="w-full" onClick={onBack}>
                        {tCommon('gotIt')}
                    </Button>
                ) : (
                    <Button variant="primary" className="w-full" onClick={idCheck.open}>
                        {idCheck.gate === 'resume' ? tCommon('continue') : t('verifyCta')}
                    </Button>
                )}
            </PageStack.Center>
            {idCheck.modals}
            <SumsubKycModals flow={kycFlow} />
        </PageStack>
    )
}
