'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    formatGateUsd,
    gatePaymentLeft,
    gateUsdLeft,
    kycGateMode,
    type KycGate,
} from '@/features/paperwork-verification/kycGate'
import { KycGateSplash } from './KycGateSplash'

export type KycGateScreenProps = {
    gate: KycGate
    starting?: boolean
    /** Not skippable by default; flip to true later to restore the "Not now" link. */
    allowSkip?: boolean
    /** deposit: opens the Add money drawer on crypto. payment: opens the checkout of the one-time payment. */
    onContinue: () => void
    /** "Not now": Home; rendered only when allowSkip is true. */
    onLater?: () => void
}

/**
 * The gate before the account is unlocked, for the listed sign-up residences only: why Peanut asks, what it asks
 * for, and that a deposit stays the person's money or that the payment is paid once. Both arms of the test share
 * the screen; only the words differ. Rendered in a shell of its own by KycGateIntro.
 */
export function KycGateScreen({ gate, starting = false, allowSkip = false, onContinue, onLater }: KycGateScreenProps) {
    const t = useTranslations('setupRedesign.kycGate')
    const mode = kycGateMode(gate)
    const amount = formatGateUsd(
        mode === 'payment' && (gate.paidUsd ?? 0) > 0 ? gatePaymentLeft(gate) : gate.requiredUsd
    )
    const left = formatGateUsd(gateUsdLeft(gate))
    const partly = mode === 'deposit' && gate.depositedUsd > 0
    const trackedShown = useRef(false)

    useEffect(() => {
        if (trackedShown.current) return
        trackedShown.current = true
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_SHOWN, {
            arm: mode,
            required_usd: gate.requiredUsd,
            partly,
        })
    }, [mode, gate.requiredUsd, partly])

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
                    if (starting) return
                    posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CTA_TAPPED, {
                        arm: mode,
                        required_usd: gate.requiredUsd,
                    })
                    onContinue()
                },
                testId: 'kyc-gate-continue',
            }}
            link={
                allowSkip && onLater ? (
                    <LinkButton onClick={onLater} disabled={starting} data-testid="kyc-gate-not-now">
                        {t('notNow')}
                    </LinkButton>
                ) : undefined
            }
        />
    )
}
