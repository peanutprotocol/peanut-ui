'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    formatGateAmount,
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
    /** `onContinue` looks for a card payment under way first */
    continueWaits?: boolean
    /** that found no answer: offers to try again, or support */
    onSupport?: () => void
    /** opens the card checkout; shown only while the API offers the card */
    onPayByCard?: () => void
    /** "Not now": Home; rendered only when allowSkip is true. */
    onLater?: () => void
}

/**
 * The gate before the account is unlocked, for the listed sign-up residences only: why Peanut asks, what it asks
 * for, and that a deposit stays the person's money or that the payment is paid once. Both arms of the test share
 * the screen; only the words differ. Rendered in a shell of its own by KycGateIntro.
 */
export function KycGateScreen({
    gate,
    starting = false,
    allowSkip = false,
    onContinue,
    continueWaits = false,
    onSupport,
    onPayByCard,
    onLater,
}: KycGateScreenProps) {
    const t = useTranslations('setupRedesign.kycGate')
    const tCommon = useTranslations('common')
    const mode = kycGateMode(gate)
    const amount = formatGateAmount(
        gate,
        mode === 'payment' && (gate.paidUsd ?? 0) > 0 ? gatePaymentLeft(gate) : gate.requiredUsd
    )
    const left = formatGateAmount(gate, gateUsdLeft(gate))
    const partly = mode === 'deposit' && gate.depositedUsd > 0
    const card = gate.cardOffered && onPayByCard ? onPayByCard : undefined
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

    const byDefault = {
        label: t(`${mode}.cta`),
        loading: starting || continueWaits,
        disabled: continueWaits,
        onClick: () => {
            if (starting || continueWaits) return
            posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CTA_TAPPED, { arm: mode, required_usd: gate.requiredUsd })
            onContinue()
        },
        testId: 'kyc-gate-continue',
    }
    const payByCard = () => {
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CTA_TAPPED, {
            arm: mode,
            required_usd: gate.requiredUsd,
            method: 'card',
        })
        card?.()
    }

    const buttons = onSupport
        ? {
              primary: { ...byDefault, label: t('card.retry') },
              secondary: { label: tCommon('contactSupport'), onClick: onSupport, testId: 'kyc-gate-support' },
          }
        : card
          ? {
                primary: { label: t('card.cta'), onClick: payByCard, testId: 'kyc-gate-pay-by-card' },
                secondary: { ...byDefault, label: t('card.useCrypto') },
            }
          : { primary: byDefault }

    return (
        <KycGateSplash
            ground="sky"
            scene="asking"
            state={`${mode}-${partly ? 'partly' : 'start'}`}
            title={partly ? t('deposit.titleMore', { left }) : t(`${mode}.title`, { amount })}
            body={card ? t('card.body') : t(`${mode}.body`)}
            line={onSupport ? t('card.loadFailed') : card ? t('card.line') : t(`${mode}.line`)}
            {...buttons}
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
