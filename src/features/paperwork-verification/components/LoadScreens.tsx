'use client'

import { useLayoutEffect } from 'react'
import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import { useOptionalAuth } from '@/context/authContext'
import { twMerge } from '@/utils/tw'
import { restoreNativeStatusBar } from '../useInsetColor'
import { StepsScreen } from './StepsScreen'
import { VerifyFooter, VerifyHeroLayout } from './VerifyLayout'
import { useKycControl } from '../analytics'

const SKELETON_ROWS = 2
const skeleton = 'animate-pulse bg-background-skeleton motion-reduce:animate-none'

/** pink-stage verify-start skeleton for first-time /verify loads; non-start flows keep the neutral steps skeleton */
export function VerifyLoading({ onBack, variant = 'steps' }: { onBack: () => void; variant?: 'start' | 'steps' }) {
    if (variant !== 'start') {
        return <StepsScreen phase="loading" onBack={onBack} />
    }
    return <VerifyStartLoading onBack={onBack} />
}

function VerifyStartLoading({ onBack }: { onBack: () => void }) {
    const tStart = useTranslations('setupRedesign.verifyStart')
    const tCommon = useTranslations('setupRedesign.common')
    const restrictions = useOptionalAuth()?.user?.residenceRestrictions
    const control = useKycControl('steps-overview')
    const cardOnly = Boolean(restrictions?.banking && !restrictions?.card)

    // the shell paints the native status bar pink; layout cleanup restores it before the next screen paints
    useLayoutEffect(() => restoreNativeStatusBar, [])

    return (
        <SetupShell screenId="advantage-control" trackControls={false}>
            <SetupScreen
                ground="pink"
                stage="compact"
                chrome={{ back: false, dots: false, lang: false }}
                state="verify-start-loading"
                testId="setup-redesign-verify-start"
                stageCopy={
                    <div className="absolute inset-x-[var(--sr-gutter)] bottom-[calc(100%-var(--sr-stage-compact)+1.5rem)] signup-sm:bottom-[calc(100%-var(--sr-stage-compact)+1rem)]">
                        <h1 className="text-heading-m text-balance signup-sm:text-heading-s">{tStart('title')}</h1>
                        <p className="mt-2 text-body-m text-foreground-primary signup-sm:mt-1 signup-sm:text-body-s">
                            {tStart(cardOnly ? 'subCard' : 'sub')}
                        </p>
                    </div>
                }
                footer={{
                    primary: {
                        label: tStart('verifyNow'),
                        disabled: true,
                        onClick: () => {},
                        testId: 'verify-steps-continue',
                    },
                    slot: (
                        <LinkButton
                            onClick={() => {
                                control.track('back', 'tap')
                                onBack()
                            }}
                            data-testid="verify-back"
                        >
                            {tCommon('notNow')}
                        </LinkButton>
                    ),
                }}
            >
                <ol aria-hidden className="flex flex-col" data-testid="verify-steps-loading">
                    {Array.from({ length: SKELETON_ROWS }, (_, index) => (
                        <li
                            key={index}
                            className="relative grid min-h-[4.625rem] grid-cols-[2rem_minmax(0,1fr)] gap-x-4 pb-6 last:min-h-8 last:pb-0"
                        >
                            {index < SKELETON_ROWS - 1 && (
                                <span className="absolute top-8 bottom-0 left-[15.5px] w-px bg-border-subtle" />
                            )}
                            <span className={twMerge('relative z-10 size-8 rounded-full', skeleton)} />
                            <span className="flex h-8 items-center">
                                <span className={twMerge('h-4 rounded-full', skeleton, index % 2 ? 'w-36' : 'w-52')} />
                            </span>
                        </li>
                    ))}
                </ol>
            </SetupScreen>
        </SetupShell>
    )
}

export function LoadFailed({
    onRetry,
    onHome,
    updating = false,
}: {
    onRetry: () => void
    onHome: () => void
    /** True when the API returned 503 (verification state temporarily updating). */
    updating?: boolean
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const controls = useKycControl('load-failed')
    return (
        <VerifyHeroLayout
            pose={updating ? 'thinking' : 'sad'}
            title={t(updating ? 'loadFailed.updatingTitle' : 'loadFailed.title')}
            description={t(updating ? 'loadFailed.updatingDescription' : 'loadFailed.description')}
            footer={
                <VerifyFooter
                    actions={
                        <Button
                            shadowSize="4"
                            className="w-full"
                            onClick={() => {
                                controls.track('retry', 'tap')
                                onRetry()
                            }}
                            data-testid="verify-retry-load"
                        >
                            {t('loadFailed.retry')}
                        </Button>
                    }
                    secondary={
                        <Button
                            variant="secondary"
                            shadowSize="4"
                            className="w-full"
                            onClick={() => {
                                controls.track('home', 'tap')
                                onHome()
                            }}
                        >
                            {t('review.cta')}
                        </Button>
                    }
                />
            }
        />
    )
}

export function VerificationOutage({ onBack }: { onBack: () => void }) {
    const t = useTranslations('kyc')
    const controls = useKycControl('outage', 'kyc_status')
    return (
        <div data-testid="verify-outage">
            <VerifyHeroLayout
                pose="sad"
                screenId="outage"
                statusTone="error"
                onBack={onBack}
                title={t('degraded.title')}
                description={t('degraded.description')}
                footer={
                    <VerifyFooter
                        actions={
                            <Button
                                className="w-full"
                                onClick={() => {
                                    controls.track('notify_me', 'tap')
                                    posthog.capture(ANALYTICS_EVENTS.KYC_DEGRADED_NOTIFY_REQUESTED)
                                    posthog.setPersonProperties({ kyc_down_notify_requested: true })
                                    onBack()
                                }}
                            >
                                {t('degraded.notifyMe')}
                            </Button>
                        }
                    />
                }
            />
        </div>
    )
}
