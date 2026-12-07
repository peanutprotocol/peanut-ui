'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import SetupTitleBlock from '@/components/Setup/components/SetupTitleBlock'
import { BridgeTermsSentence } from '@/components/Kyc/BridgeTermsSentence'
import { KycControlScreenProvider, useKycControl } from '../analytics'
import type { ExitForNow } from '../exitForNow.types'
import { ExitButton } from './ExitButton'
import { VerifyFooter, VerifyQuestionLayout } from './VerifyLayout'

/**
 * The ID check's step before the ID document when bank is in the plan (TASK-25694): Bridge opens the
 * bank accounts at the approval, so its terms are accepted here, before the customer exists. "Not now"
 * goes on to the ID; Bridge's own page then asks for the terms once the customer exists.
 */
export function BridgeTermsStepScreen({
    documents,
    progress,
    accepting,
    failed,
    onAccept,
    onSkip,
    onBack,
    onExit,
}: {
    documents: { terms: string; privacy: string }
    progress: { current: number; total: number }
    accepting: boolean
    /** the last acceptance was not saved */
    failed: boolean
    onAccept: () => void
    onSkip: () => void
    onBack: () => void
    onExit?: ExitForNow
}) {
    const t = useTranslations('kyc')
    const controls = useKycControl('bridge-terms')
    return (
        <KycControlScreenProvider value="bridge-terms">
            <VerifyQuestionLayout
                progress={progress}
                onBack={onBack}
                close={onExit && <ExitButton onExit={onExit} screenId="bridge-terms" />}
                footer={
                    <VerifyFooter
                        actions={
                            <Button
                                shadowSize="4"
                                className="w-full"
                                loading={accepting}
                                disabled={accepting}
                                onClick={() => {
                                    controls.track('accept_terms', 'tap')
                                    onAccept()
                                }}
                                data-testid="verify-bridge-terms-accept"
                            >
                                {t('bridgeTerms.accept')}
                            </Button>
                        }
                        secondary={
                            <LinkButton
                                disabled={accepting}
                                onClick={() => {
                                    controls.track('not_now', 'tap')
                                    onSkip()
                                }}
                            >
                                {t('bridgeTos.notNow')}
                            </LinkButton>
                        }
                    >
                        {failed && (
                            <Callout priority="error" className="w-full text-left">
                                {t('bridgeTerms.saveFailed')}
                            </Callout>
                        )}
                    </VerifyFooter>
                }
            >
                <SetupTitleBlock
                    title={t('bridgeTos.title')}
                    description={<BridgeTermsSentence documents={documents} />}
                    size="s"
                />
            </VerifyQuestionLayout>
        </KycControlScreenProvider>
    )
}
