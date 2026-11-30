import { Button } from '@/components/0_Bruddle/Button'
import { PaymentInfoRow } from '@/components/Payment/PaymentInfoRow'
import { KYCStatusDrawerItem } from '../KYCStatusDrawerItem'
import { KycFailedContent } from '../KycFailedContent'
import Card from '@/components/Global/Card'
import { useMemo } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useKycControl } from '@/features/paperwork-verification/analytics'

// this component shows the identity-verification status when it's failed/rejected.
//
// `isTerminal` decides the ending, and getting it wrong is user-visible in both
// directions. Terminal (fraud, sanctions, age, forgery) means the decision is
// made: no retry — it cannot pass — and no reject labels, because naming the
// cause carries compliance exposure and tips off the people it describes.
// Support IS offered there, because a human can review a misclassification.
// Non-terminal means our check errored, so a retry is genuinely worth offering.
//
// reads the provider-agnostic identity fields + normalized reject labels. The
// backend's actionMessage is a pure function of status, so its presence gates the
// reason row while the copy itself comes from the catalog. No provider names.
type KycFailedProps = {
    actionMessage?: string
    rejectLabels?: string[] | null
    reviewedAt?: string
    onRetry: () => void
    isLoading?: boolean
    /** a terminal cause the app can name (e.g. a rejected imported identity) */
    terminalMessage?: string
    /** the reason's own title in place of "Failed" (a duplicate ID) */
    statusText?: string
} & (
    | {
          // A terminal render drops the retry button, so "Contact support" is the
          // only action left — the type forces the container to wire it up.
          isTerminal: true
          onContactSupport: () => void
      }
    | {
          isTerminal?: false
          onContactSupport?: () => void
      }
)

export const KycFailed = ({
    actionMessage,
    rejectLabels,
    reviewedAt,
    onRetry,
    isLoading,
    isTerminal = false,
    onContactSupport,
    terminalMessage,
    statusText,
}: KycFailedProps) => {
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    const format = useFormatter()
    const control = useKycControl('kyc-status', 'kyc_status')

    const rejectedOn = useMemo(() => {
        if (!reviewedAt) return t('notAvailable')
        try {
            const date = new Date(reviewedAt)
            if (isNaN(date.getTime())) return t('notAvailable')
            return format.dateTime(date, { year: 'numeric', month: 'long', day: 'numeric' })
        } catch (error) {
            console.error('failed to parse reviewedAt date:', error)
            return t('notAvailable')
        }
    }, [reviewedAt, format, t])

    const hasReason = !!actionMessage

    return (
        <div className="space-y-4">
            <KYCStatusDrawerItem status="failed" customText={statusText} />

            <Card position="solo" className="py-0">
                <PaymentInfoRow label={t('rejectedOn')} value={rejectedOn} hideBottomBorder={!hasReason} />
                {hasReason && (
                    <PaymentInfoRow
                        label={t('reason')}
                        value={statusText ?? t('actionMessageFailed')}
                        hideBottomBorder
                    />
                )}
            </Card>

            <KycFailedContent rejectLabels={rejectLabels} isTerminal={isTerminal} terminalMessage={terminalMessage} />

            {isTerminal ? (
                <Button
                    variant="primary"
                    className="w-full"
                    shadowSize="4"
                    onClick={() => {
                        control.track('support', 'tap')
                        onContactSupport?.()
                    }}
                >
                    {tCommon('contactSupport')}
                </Button>
            ) : (
                <Button
                    icon="retry"
                    variant="primary"
                    className="w-full"
                    shadowSize="4"
                    onClick={() => {
                        control.track('retry', 'tap')
                        onRetry()
                    }}
                    disabled={isLoading}
                >
                    {isLoading ? tCommon('loading') : t('retryVerification')}
                </Button>
            )}
        </div>
    )
}
