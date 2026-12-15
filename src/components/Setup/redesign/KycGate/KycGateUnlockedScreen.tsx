'use client'

import { useTranslations } from 'next-intl'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { formatGateUsd, kycGateMode, type KycGate } from '@/features/paperwork-verification/kycGate'
import { KycGateSplash } from './KycGateSplash'

/**
 * The moment after the gate: the account is unlocked, and the ID check is next. Pink, as the Celebration this
 * person did not get its buttons on; its button and link are Verify start's, so the next screen is the one every
 * other new user sees.
 */
export function KycGateUnlockedScreen({
    gate,
    starting = false,
    onVerify,
    onLater,
}: {
    gate: KycGate
    starting?: boolean
    onVerify: () => void
    onLater: () => void
}) {
    const t = useTranslations('setupRedesign.kycGate')
    const tStart = useTranslations('setupRedesign.verifyStart')
    const mode = kycGateMode(gate)
    return (
        <KycGateSplash
            ground="pink"
            scene="unlocked"
            state={`${mode}-unlocked`}
            title={t('unlocked.title')}
            body={t(`unlocked.${mode}Body`, { amount: formatGateUsd(gate.requiredUsd) })}
            line={t('unlocked.next')}
            primary={{
                label: tStart('verifyNow'),
                loading: starting,
                onClick: () => {
                    if (!starting) onVerify()
                },
                testId: 'kyc-gate-verify',
            }}
            link={
                <LinkButton onClick={onLater} disabled={starting} data-testid="kyc-gate-remind-later">
                    {tStart('remindLater')}
                </LinkButton>
            }
        />
    )
}
