'use client'

import { useTranslations } from 'next-intl'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import { useShellDevice } from '@/components/Setup/redesign/shell/useShellDevice'
import { StepTimeline } from '@/features/paperwork-verification/components/StepTimeline'
import { WhyWeAskSheet } from '@/features/paperwork-verification/components/WhyWeAskSheet'
import { formatGateUsd, gateUsdLeft, kycGateMode, type KycGate } from '@/features/paperwork-verification/kycGate'
import { useResidenceRestrictions } from '@/hooks/useResidenceRestrictions'
import { KycGateArt } from './KycGateArt'
import { KycGateCard } from './KycGateCard'

export type KycGateScreenProps = {
    gate: KycGate
    /**
     * `link`: "Not now" under the button leaves for Home (the gate shows again where the ID check starts).
     * `none`: no way past; the slot answers "Why?" instead.
     */
    dismiss: 'link' | 'none'
    starting?: boolean
    /** deposit: opens Add money. fee: opens the payment. */
    onContinue: () => void
    onLater?: () => void
    onWhy?: (action: 'open' | 'dismiss' | 'got_it') => void
}

/**
 * The gate before the first ID check, drawn as Verify start's sibling: a band with what to do and what it means for
 * the person's money, the steps to the accounts with this one first, and one card of money facts. Sky ground, so it
 * never shares a ground with the Celebration before it or Verify start after it. Both variants of the A/B test
 * share the layout; only the words and the card differ. Rendered in a shell of its own by KycGateIntro.
 */
export function KycGateScreen({ gate, dismiss, starting = false, onContinue, onLater, onWhy }: KycGateScreenProps) {
    const t = useTranslations('setupRedesign.kycGate')
    const restrictions = useResidenceRestrictions()
    // a small phone keeps the two steps the person acts on; what they open is the next screen's first line
    const sm = useShellDevice() === 'sm'
    const mode = kycGateMode(gate)
    const amount = formatGateUsd(gate.requiredUsd)
    const left = formatGateUsd(gateUsdLeft(gate))
    const partly = mode === 'deposit' && gate.depositedUsd > 0
    const opens = restrictions.banking && !restrictions.card ? 'stepCard' : restrictions.card ? 'stepBank' : 'stepOpen'

    return (
        <SetupScreen
            ground="sky"
            stage="compact"
            chrome={{ back: false, dots: false, lang: false }}
            state={`${mode}-${partly ? 'partly' : 'start'}-${dismiss}`}
            testId="kyc-gate"
            stageCopy={
                <>
                    <KycGateArt />
                    {/* the band's copy sits on its bottom edge, as on Verify start */}
                    <div className="absolute inset-x-[var(--sr-gutter)] bottom-[calc(100%-var(--sr-stage-compact)+1.5rem)] signup-sm:bottom-[calc(100%-var(--sr-stage-compact)+1rem)]">
                        <h1 className="text-heading-m text-balance signup-sm:text-heading-s">
                            {partly ? t('deposit.titleMore', { left }) : t(`${mode}.title`, { amount })}
                        </h1>
                        <p className="mt-2 text-body-m text-foreground-primary signup-sm:mt-1 signup-sm:text-body-s">
                            {t(`${mode}.sub`, { amount })}
                        </p>
                    </div>
                </>
            }
            footer={{
                primary: {
                    label: partly ? t('deposit.ctaMore', { left }) : t(`${mode}.cta`, { amount }),
                    loading: starting,
                    onClick: () => {
                        if (!starting) onContinue()
                    },
                    testId: 'kyc-gate-continue',
                },
                slot:
                    dismiss === 'link' ? (
                        <LinkButton onClick={onLater} disabled={starting} data-testid="kyc-gate-not-now">
                            {t('notNow')}
                        </LinkButton>
                    ) : (
                        <WhyWeAskSheet
                            link={t('why', { amount })}
                            title={t('why', { amount })}
                            reasons={[t('whyCost'), t(`${mode}.whyMoney`, { amount })]}
                            testId="kyc-gate-why"
                            onOpen={() => onWhy?.('open')}
                            onDismiss={() => onWhy?.('dismiss')}
                            onGotIt={() => onWhy?.('got_it')}
                        />
                    ),
            }}
        >
            <StepTimeline
                rows={[
                    { key: 'money', label: t(`${mode}.stepMoney`, { amount }), state: 'current' },
                    { key: 'id', label: t('stepIdCheck'), state: 'next' },
                    ...(sm ? [] : [{ key: 'opens', label: t(opens), state: 'next' as const }]),
                ]}
                doneLabel={t('stepDone')}
                testId="kyc-gate-steps"
            />
            {/* 16 px under the card on top of the shell's own 16: the card never sits on the button */}
            <div className="mt-6 pb-4">
                <KycGateCard gate={gate} />
            </div>
        </SetupScreen>
    )
}
