'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Callout } from '@/components/0_Bruddle/Callout'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { formatGateUsd, offersPayment, usdLeft, type KycGateChoice } from '@/features/paperwork-verification/kycGate'

export type KycGateChoiceScreenProps = {
    choice: KycGateChoice
    /** the payment is being opened */
    opening?: boolean
    /** it could not be opened */
    failed?: boolean
    onPay: () => void
    onDeposit: () => void
    onSupport: () => void
}

/**
 * The gate for a person who chooses: pay Peanut a small price, or add a larger amount that stays theirs. Each row says
 * what it costs and what comes back; once part of it arrived, how much. A tap goes on; coming back here changes the choice.
 */
export function KycGateChoiceScreen({
    choice,
    opening = false,
    failed = false,
    onPay,
    onDeposit,
    onSupport,
}: KycGateChoiceScreenProps) {
    const t = useTranslations('setupRedesign.kycGate.choice')
    const tCheckout = useTranslations('setupRedesign.kycGate.checkout')
    const { payment, deposit } = choice
    const tDeposit = useTranslations('setupRedesign.kycGate.deposit')
    const inReview = payment?.status === 'review'
    const canPay = offersPayment(choice)
    const depositLeft = formatGateUsd(usdLeft(deposit.requiredUsd, deposit.depositedUsd))
    const shown = useRef(false)
    useEffect(() => {
        if (shown.current) return
        shown.current = true
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_SHOWN, { arm: 'choice', required_usd: deposit.requiredUsd })
    }, [deposit.requiredUsd])

    const pick = (arm: 'payment' | 'deposit', requiredUsd: number, go: () => void) => () => {
        if (opening) return
        posthog.capture(ANALYTICS_EVENTS.KYC_GATE_CTA_TAPPED, { arm, required_usd: requiredUsd })
        go()
    }

    return (
        <SetupScreen
            ground="sky"
            stage="compact"
            chrome={{ back: false, dots: false, lang: false }}
            state={inReview ? 'choice-review' : 'choice'}
            testId="kyc-gate"
            stageCopy={
                // on the band's bottom edge, as Verify start's
                <div className="absolute inset-x-[var(--sr-gutter)] bottom-[calc(100%-var(--sr-stage-compact)+1.5rem)] signup-sm:bottom-[calc(100%-var(--sr-stage-compact)+1rem)]">
                    <h1 className="text-heading-m text-balance signup-sm:text-heading-s">
                        {canPay
                            ? t('title')
                            : deposit.depositedUsd > 0
                              ? tDeposit('titleMore', { left: depositLeft })
                              : tDeposit('title', { amount: depositLeft })}
                    </h1>
                    <p className="mt-2 text-body-m text-foreground-primary signup-sm:mt-1 signup-sm:text-body-s">
                        {t('sub')}
                    </p>
                </div>
            }
            footer={null}
        >
            {failed && (
                <div className="mb-4">
                    <Callout priority="error">{tCheckout('loadFailed')}</Callout>
                </div>
            )}
            <ListGroup>
                <ListItem
                    leading={<IconBubble {...CONCEPT_ICONS.addMoney} icon="plus" size="s" />}
                    title={t(deposit.depositedUsd > 0 ? 'depositMore' : 'deposit', {
                        amount: depositLeft,
                    })}
                    body={
                        deposit.depositedUsd > 0
                            ? t('arrived', { amount: formatGateUsd(deposit.depositedUsd) })
                            : t('depositBody')
                    }
                    disabled={opening}
                    bodyWrap
                    chevron
                    onClick={pick('deposit', deposit.requiredUsd, onDeposit)}
                    data-testid="kyc-gate-choose-deposit"
                />
                {payment && (
                    <ListItem
                        leading={<IconBubble {...CONCEPT_ICONS.verification} size="s" />}
                        title={
                            inReview
                                ? t('reviewTitle')
                                : t(payment.paidUsd > 0 ? 'payMore' : 'pay', {
                                      amount: formatGateUsd(usdLeft(payment.requiredUsd, payment.paidUsd)),
                                  })
                        }
                        body={
                            inReview
                                ? t('reviewBody')
                                : payment.paidUsd > 0
                                  ? t('arrived', { amount: formatGateUsd(payment.paidUsd) })
                                  : t('payBody')
                        }
                        disabled={opening}
                        bodyWrap
                        chevron
                        onClick={inReview ? onSupport : pick('payment', payment.requiredUsd, onPay)}
                        data-testid="kyc-gate-choose-payment"
                    />
                )}
            </ListGroup>
        </SetupScreen>
    )
}
