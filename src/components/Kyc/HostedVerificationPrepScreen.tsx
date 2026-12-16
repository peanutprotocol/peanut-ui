'use client'

import { useLayoutEffect } from 'react'
import { useTranslations } from 'next-intl'
import { Callout } from '@/components/0_Bruddle/Callout'
import { PeanutDoesntStoreAnyPersonalInformation } from '@/components/Kyc/PeanutDoesntStoreAnyPersonalInformation'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import { StepTimeline, type StepTimelineRow } from '@/features/paperwork-verification/components/StepTimeline'
import { restoreNativeStatusBar } from '@/features/paperwork-verification/useInsetColor'
import { useVerifyShellHold } from '@/utils/verify-shell'

/**
 * pink verify-start prep screen for bridge's hosted verification (standard 3-step or selfie-only).
 * holds the verify shell so the app shell drops its bottom nav and gutters while this full-screen view is shown.
 */
export function HostedVerificationPrepScreen({
    isSelfie,
    isAdvisory,
    isStarting,
    isSettling,
    stillPendingAfterReturn,
    error,
    onBack,
    onStart,
    onPrivacyHelp,
}: {
    isSelfie: boolean
    isAdvisory: boolean
    isStarting: boolean
    isSettling: boolean
    stillPendingAfterReturn: boolean
    error: string | null
    onBack: () => void
    onStart: () => void
    onPrivacyHelp: () => void
}) {
    const t = useTranslations('kyc.hostedPrep')
    const tPrep = useTranslations('kyc.prep')
    const tKyc = useTranslations('kyc')
    const tSteps = useTranslations('kyc.paperworkVerification.steps')
    const tCommon = useTranslations('common')

    useVerifyShellHold()
    // the shell paints the native status bar pink; layout cleanup restores it before the next screen paints
    useLayoutEffect(() => restoreNativeStatusBar, [])

    const rows: StepTimelineRow[] = isSelfie
        ? [
              {
                  key: 'selfie',
                  label: tPrep('items.selfie.title'),
                  description: t('selfieReturnHint'),
                  descriptionTestId: 'hosted-selfie-return-hint',
                  state: 'current',
              },
          ]
        : [
              {
                  key: 'id',
                  label: tPrep('items.id.title'),
                  description: tPrep('items.id.body'),
                  state: 'current',
              },
              {
                  key: 'selfie',
                  label: tPrep('items.selfie.title'),
                  description: tPrep('items.selfie.body'),
                  state: 'next',
              },
              {
                  key: 'proofOfAddress',
                  label: tPrep('items.proofOfAddress.title'),
                  description: tPrep('items.proofOfAddress.body'),
                  state: 'next',
              },
          ]

    return (
        <SetupShell screenId="advantage-control" showBackButton onBack={onBack} trackControls={false}>
            <SetupScreen
                ground="pink"
                stage="compact"
                chrome={{ back: true, dots: false, lang: false }}
                state={isSelfie ? 'hosted-prep-selfie' : 'hosted-prep'}
                testId="hosted-prep-screen"
                panelClassName="pb-4"
                stageCopy={
                    <div className="absolute inset-x-[var(--sr-gutter)] bottom-[calc(100%-var(--sr-stage-compact)+0.75rem)]">
                        <h1 className="text-heading-m text-balance signup-sm:text-heading-s">
                            {isSelfie ? t('selfieTitle') : t('prepTitle')}
                        </h1>
                        <p className="mt-1.5 text-body-s text-foreground-primary signup-sm:mt-1">
                            {isSelfie
                                ? t('descriptionSelfie')
                                : isAdvisory
                                  ? t('descriptionAdvisory')
                                  : t('description')}
                        </p>
                    </div>
                }
                footer={{
                    primary: {
                        label: isStarting
                            ? tCommon('loading')
                            : isSelfie
                              ? tKyc('continueVerification')
                              : tPrep('startCta'),
                        disabled: isStarting || isSettling,
                        onClick: onStart,
                    },
                    slot: (
                        <PeanutDoesntStoreAnyPersonalInformation
                            className="w-full justify-center"
                            onOpen={onPrivacyHelp}
                        />
                    ),
                }}
            >
                <div className="flex flex-col gap-4" data-testid="kyc-prep-checklist">
                    <StepTimeline rows={rows} doneLabel={tSteps('done')} />
                    {!isSelfie && (
                        <Callout
                            priority="attention"
                            title={tPrep('singleSession.title')}
                            data-testid="kyc-prep-single-session"
                        >
                            <span className="flex flex-col gap-2 text-body-s">
                                <span>{tPrep('singleSession.body')}</span>
                                <span>{tPrep('howLong.hosted')}</span>
                            </span>
                        </Callout>
                    )}
                    {/* callout carries role="alert" so a screen reader hears launch failures */}
                    {error && (
                        <Callout priority="error" data-testid="hosted-start-error">
                            {error}
                        </Callout>
                    )}
                    {isSettling && (
                        <Callout priority="info" data-testid="hosted-settling">
                            {t('checking')}
                        </Callout>
                    )}
                    {stillPendingAfterReturn && !isSettling && (
                        <Callout priority="attention" data-testid="hosted-still-pending">
                            {t('stillPending')}
                        </Callout>
                    )}
                </div>
            </SetupScreen>
        </SetupShell>
    )
}
