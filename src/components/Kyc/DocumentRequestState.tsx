'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { Card } from '@/components/0_Bruddle/Card'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import type { IconName } from '@/components/Global/Icons/Icon'
import { useKycControl } from '@/features/paperwork-verification/analytics'

interface DocumentRequestStateProps {
    /** Leading icon inside the yellow bubble; defaults to `'user-id'`. */
    icon?: IconName
    /** Defaults to "One more document needed"; a check on the provider's own page names itself. */
    title?: string
    /** What the provider asked for, in its words ("We need a valid proof of address document."). */
    reason?: React.ReactNode
    /** What the document unlocks, when the screen says it ("…to finish your card application."). */
    body?: string | null
    /** Optional supporting content between the text and the CTA (e.g. consent document links). */
    content?: React.ReactNode
    ctaLabel: string
    /** null when the CTA opens the provider's page rather than an upload. */
    ctaIcon?: IconName | null
    onCta: () => void
    ctaLoading?: boolean
    ctaTestId?: string
    reasonTestId?: string
    error?: string | null
    /** Optional status notice rendered above the CTA (e.g. settle-window progress or return hint). */
    notice?: { priority: 'info' | 'attention'; text: string; testId?: string }
    onContactSupport?: () => void
    /** Optional tertiary link override (for example, "Got it" under a working-route primary CTA). */
    secondaryAction?: { label: string; onClick: () => void; control?: string }
}

/**
 * The one look for "a provider needs one more document", wherever the user meets
 * it: the Card tab and Add money (bank and local transfers). A request is a step
 * to take, not a failure, so it carries the yellow action icon, never the red one.
 * It sits on a Card, as every full-page state screen does (CenteredStatusCard, the peso order cards).
 */
export function DocumentRequestState({
    icon = 'user-id',
    title,
    reason,
    body,
    content,
    ctaLabel,
    ctaIcon = 'upload-cloud',
    onCta,
    ctaLoading = false,
    ctaTestId,
    reasonTestId,
    error,
    notice,
    onContactSupport,
    secondaryAction,
}: DocumentRequestStateProps) {
    const { track } = useKycControl('provider-request', 'kyc_provider_request')
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    return (
        <Card className="items-center gap-4 p-6 text-center" data-testid="document-request">
            <IconBubble icon={icon} size="l" color="yellow" />
            <div className="flex flex-col gap-3">
                <h1 className="text-heading-s text-foreground-primary">{title ?? t('documentRequest.title')}</h1>
                {reason && (
                    <div className="text-foreground-secondary" data-testid={reasonTestId}>
                        {reason}
                    </div>
                )}
                {body && <p className="text-foreground-secondary">{body}</p>}
            </div>
            {content}
            {notice && (
                <Callout priority={notice.priority} className="w-full text-left" data-testid={notice.testId}>
                    {notice.text}
                </Callout>
            )}
            <Button
                variant="primary"
                shadowSize="4"
                className="h-11 w-full"
                icon={ctaIcon ?? undefined}
                loading={ctaLoading}
                disabled={ctaLoading}
                onClick={() => {
                    track('continue', 'tap')
                    onCta()
                }}
                data-testid={ctaTestId}
            >
                {ctaLabel}
            </Button>
            {error && (
                <Callout priority="error" className="w-full text-left">
                    {error}
                </Callout>
            )}
            {secondaryAction ? (
                <LinkButton
                    onClick={() => {
                        track(secondaryAction.control ?? 'secondary', 'tap')
                        secondaryAction.onClick()
                    }}
                >
                    {secondaryAction.label}
                </LinkButton>
            ) : (
                onContactSupport && (
                    <LinkButton
                        onClick={() => {
                            track('support', 'tap')
                            onContactSupport()
                        }}
                    >
                        {tCommon('contactSupport')}
                    </LinkButton>
                )
            )}
        </Card>
    )
}
