'use client'

import { useTranslations } from 'next-intl'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { formatGateUsd, gateUsdLeft, kycGateMode, type KycGate } from '@/features/paperwork-verification/kycGate'
import { KycGateSplash } from './KycGateSplash'

export type KycGateScreenProps = {
    gate: KycGate
    starting?: boolean
    /** deposit: opens the Add money drawer on crypto. payment: opens the checkout of the one-time payment. */
    onContinue: () => void
    /** "Not now": Home; the gate shows again where the ID check starts */
    onLater: () => void
}

/**
 * The gate before the account is unlocked, for the listed sign-up residences only: why Peanut asks, what it asks
 * for, and that a deposit stays the person's money or that the payment is paid once. Both arms of the test share
 * the screen; only the words differ. Rendered in a shell of its own by KycGateIntro.
 */
export function KycGateScreen({ gate, starting = false, onContinue, onLater }: KycGateScreenProps) {
    const t = useTranslations('setupRedesign.kycGate')
    const mode = kycGateMode(gate)
    const amount = formatGateUsd(gate.requiredUsd)
    const left = formatGateUsd(gateUsdLeft(gate))
    const partly = mode === 'deposit' && gate.depositedUsd > 0

    return (
        <KycGateSplash
            ground="sky"
            scene="asking"
            state={`${mode}-${partly ? 'partly' : 'start'}`}
            title={partly ? t('deposit.titleMore', { left }) : t(`${mode}.title`, { amount })}
            body={t(`${mode}.body`)}
            line={t(`${mode}.line`, { amount })}
            primary={{
                label: partly ? t('deposit.ctaMore', { left }) : t(`${mode}.cta`, { amount }),
                loading: starting,
                onClick: () => {
                    if (!starting) onContinue()
                },
                testId: 'kyc-gate-continue',
            }}
            link={
                <LinkButton onClick={onLater} disabled={starting} data-testid="kyc-gate-not-now">
                    {t('notNow')}
                </LinkButton>
            }
        />
    )
}
