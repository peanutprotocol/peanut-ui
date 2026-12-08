'use client'

import posthog from 'posthog-js'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { StepsScreen } from './StepsScreen'
import { VerifyFooter, VerifyHeroLayout } from './VerifyLayout'
import { useKycControl } from '../analytics'

/** Every load in this flow opens on the steps timeline with its rows still to fill: never a loading mascot. */
export function VerifyLoading({ onBack }: { onBack: () => void }) {
    return <StepsScreen phase="loading" onBack={onBack} />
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
