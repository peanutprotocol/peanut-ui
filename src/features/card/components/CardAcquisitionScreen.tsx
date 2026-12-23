'use client'

import { startTransition, useCallback, useEffect, useRef, useState } from 'react'
import { useQueryState, parseAsStringEnum } from 'nuqs'
import { useReducedMotion } from 'framer-motion'
import { useTranslations } from 'next-intl'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Button } from '@/components/0_Bruddle/Button'
import NavHeader from '@/components/Global/NavHeader'
import { HoldToClaimButton } from '@/components/Global/HoldToClaimButton'
import { ScaledPixelatedCardFace } from '@/components/Card/share-asset/ScaledPixelatedCardFace'
import AddCardEntryScreen from '@/components/Card/AddCardEntryScreen'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import type { ShakeIntensity } from '@/hooks/useHoldToClaim'
import { getShakeClass } from '@/utils/perk.utils'
import { readStoredValue, writeStoredValue } from '@/utils/safe-storage'
import { shootDoubleStarConfetti } from '@/utils/confetti'
import {
    captureCardGateAddFundsTapped,
    captureCardGateStepViewed,
    type CardGateStep,
} from '@/features/card/card-gate-analytics'
import { cardOpenBankKey } from '@/features/card/cardAddMoney'
import { CardFundingStep } from './CardFundingStep'

const STEPS = ['eligibility', 'looking-up', 'available', 'funding', 'entry'] as const

export function CardMilestoneScreen({
    issued = false,
    funded = false,
    onContinue,
}: {
    issued?: boolean
    funded?: boolean
    onContinue: () => void
}) {
    const t = useTranslations('card.onboarding')
    const tCommon = useTranslations('common')
    const reducedMotion = useReducedMotion()
    const celebrated = useRef(false)
    useEffect(() => {
        if (celebrated.current) return
        celebrated.current = true
        if (!reducedMotion) shootDoubleStarConfetti({ origin: { x: 0.5, y: 0.4 } })
    }, [reducedMotion])
    return (
        <PageStack>
            <NavHeader title={t('navTitle')} hideBackBtn />
            <PageStack.Center>
                {!issued && (
                    <div className="w-full pb-2" aria-hidden>
                        <ScaledPixelatedCardFace last4="????" />
                    </div>
                )}
                <TitleBlock
                    title={<h1>{t(issued ? 'issuedTitle' : 'availableTitle')}</h1>}
                    description={<p>{t(issued ? 'issuedBody' : funded ? 'fundedBody' : 'fundingBody')}</p>}
                    align={issued ? 'center' : 'start'}
                    size="s"
                />
            </PageStack.Center>
            <PageStack.Footer>
                <Button variant="primary" className="w-full" onClick={onContinue}>
                    {issued ? t('viewCard') : funded ? tCommon('continue') : t('addFunds')}
                </Button>
            </PageStack.Footer>
        </PageStack>
    )
}

/** The screen the acquisition flow shows; null during the `looking-up` animation. */
function shownGateStep(
    eligible: boolean,
    fundingRequired: boolean,
    currentStep: (typeof STEPS)[number]
): CardGateStep | null {
    // Unknown residence still goes through the existing verification path;
    // it must never skip straight to the balance prompt.
    if (!eligible || (currentStep === 'entry' && !fundingRequired)) return 'entry'
    if (fundingRequired || currentStep === 'funding') return 'funding'
    if (currentStep === 'available') return 'available'
    if (currentStep === 'eligibility') return 'eligibility'
    return null
}

/** Figma: Peanut WIP Slava / STEPS / 04 SPEND (19068:2985).
 * Presentation steps only. The live balance and provider state always own application access. */
export function CardAcquisitionScreen({
    userId,
    eligible,
    funded,
    fundingRequired,
    needsFundingBeforeApply = false,
    balanceKnown = true,
    balanceUnavailable = false,
    onRetryBalance,
    spendableUsd,
    onApply,
    onPrev,
    applyError,
}: {
    userId: string
    eligible: boolean
    funded: boolean
    fundingRequired: boolean
    needsFundingBeforeApply?: boolean
    /** False while the first balance read is in flight: `funded` is not yet true or false. */
    balanceKnown?: boolean
    /** True when the balance read failed and no balance could be read. */
    balanceUnavailable?: boolean
    onRetryBalance?: () => void
    /** The spendable balance in dollars, undefined while unknown: the funding step names the gap from it. */
    spendableUsd?: number
    onApply: () => void | Promise<void>
    onPrev: () => void
    applyError?: string | null
}) {
    const t = useTranslations('card')
    const [step, setStep] = useQueryState('card_step', parseAsStringEnum([...STEPS]))
    const seenKey = `card_anticipation_completed_v1:${userId}`
    const [seen] = useState(() => readStoredValue(seenKey) === '1')
    const currentStep = step ?? (seen ? (funded ? 'entry' : 'funding') : 'eligibility')
    const [shake, setShake] = useState<{ on: boolean; intensity: ShakeIntensity }>({ on: false, intensity: 'none' })
    const [revealing, setRevealing] = useState(false)
    const reducedMotion = useReducedMotion()
    const { triggerHaptic } = useAppHaptic()
    const continueToEntry = useCallback(() => void setStep('entry', { history: 'replace' }), [setStep])

    useEffect(() => {
        if (currentStep !== 'looking-up') return
        const shakeTimer = setTimeout(
            () => {
                setRevealing(true)
                if (!reducedMotion) triggerHaptic()
            },
            reducedMotion ? 0 : 600
        )
        const revealTimer = setTimeout(
            () => void setStep('available', { history: 'replace' }),
            reducedMotion ? 0 : 1100
        )
        return () => {
            clearTimeout(shakeTimer)
            clearTimeout(revealTimer)
        }
    }, [currentStep, reducedMotion, triggerHaptic, setStep])

    const shownStep = shownGateStep(eligible, fundingRequired, currentStep)
    const minBalanceShown =
        shownStep === 'funding' || shownStep === 'available' || (shownStep === 'entry' && needsFundingBeforeApply)
    const lastStepViewRef = useRef<string | null>(null)
    useEffect(() => {
        if (!shownStep || !balanceKnown) return
        const view = `${shownStep}:${funded}:${minBalanceShown}`
        if (lastStepViewRef.current === view) return
        lastStepViewRef.current = view
        captureCardGateStepViewed(shownStep, funded, minBalanceShown)
    }, [shownStep, funded, minBalanceShown, balanceKnown])

    if (shownStep === 'entry') {
        return (
            <AddCardEntryScreen
                onApply={
                    needsFundingBeforeApply
                        ? () => {
                              captureCardGateAddFundsTapped('entry', funded)
                              writeStoredValue(cardOpenBankKey(userId), '1', 'sessionStorage')
                              return onApply()
                          }
                        : onApply
                }
                onPrev={onPrev}
                applyError={applyError}
                needsFundingBeforeApply={needsFundingBeforeApply}
            />
        )
    }

    if (shownStep === 'funding') {
        return (
            <CardFundingStep
                userId={userId}
                funded={funded}
                balanceKnown={balanceKnown}
                balanceUnavailable={balanceUnavailable}
                onRetryBalance={onRetryBalance}
                spendableUsd={spendableUsd}
                onPrev={onPrev}
                onContinue={continueToEntry}
            />
        )
    }

    if (shownStep === 'available') {
        return (
            <CardMilestoneScreen
                funded={funded}
                onContinue={() => {
                    if (!funded) {
                        captureCardGateAddFundsTapped('available', funded)
                        writeStoredValue(cardOpenBankKey(userId), '1', 'sessionStorage')
                    }
                    writeStoredValue(seenKey, '1')
                    // nuqs renders the next step before writing history. A late /card write
                    // cancels a bank page push, even the automatic single-page shortcut.
                    startTransition(async () => {
                        await setStep(funded ? 'entry' : 'funding', { history: 'push' })
                    })
                }}
            />
        )
    }

    const lookingUp = currentStep === 'looking-up'
    return (
        <PageStack
            gap="6"
            className={getShakeClass(
                !reducedMotion && (lookingUp ? revealing : shake.on),
                lookingUp ? 'strong' : shake.intensity
            )}
        >
            <NavHeader title={t('onboarding.navTitle')} onPrev={onPrev} />
            <div className="flex flex-col gap-2 text-center" aria-live="polite">
                <h1 className="text-heading-s text-foreground-primary">
                    {t(lookingUp ? 'onboarding.lookingUpTitle' : 'eligibility.title')}
                </h1>
                <p className="text-body-m text-foreground-secondary">
                    {t(lookingUp ? 'onboarding.lookingUpBody' : 'eligibility.description')}
                </p>
            </div>
            <ScaledPixelatedCardFace last4="????" blurAll />
            {!lookingUp && (
                <PageStack.Footer>
                    <HoldToClaimButton
                        onComplete={() => void setStep('looking-up', { history: 'replace' })}
                        onShakeChange={(on, intensity) => setShake({ on, intensity })}
                        ariaLabel={t('eligibility.holdAriaLabel')}
                    >
                        {t('eligibility.cta')}
                    </HoldToClaimButton>
                </PageStack.Footer>
            )}
        </PageStack>
    )
}
