'use client'

import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import { Callout } from '@/components/0_Bruddle/Callout'
import { BulletList } from '@/components/0_Bruddle/BulletList'
import { Icon } from '@/components/Global/Icons/Icon'
import { useTranslations } from 'next-intl'
import { useModalsContext } from '@/context/ModalsContext'
import { LIMITS_COPY, type LimitsWarningItem } from '../utils'

export type LimitsWarningType = 'attention' | 'error'

export interface LimitsWarningCardProps {
    type: LimitsWarningType
    /** English fallback; `titleKind` takes precedence when set */
    title: string
    titleKind?: 'blocking' | 'attention'
    items: LimitsWarningItem[]
    showSupportLink?: boolean
    /** when set, shows an "Increase my limits" button instead of the support link */
    onIncreaseLimits?: () => void
    /** loading state for the increase limits action */
    isIncreaseLimitsLoading?: boolean
    className?: string
}

/**
 * reusable card for displaying limit warnings (yellow) or blocking errors (red)
 * used across qr payments, add money, and withdraw flows
 */
export default function LimitsWarningCard({
    type,
    title,
    titleKind,
    items,
    showSupportLink = true,
    onIncreaseLimits,
    isIncreaseLimitsLoading,
    className,
}: LimitsWarningCardProps) {
    const t = useTranslations('limits')
    const tCommon = useTranslations('common')
    const { openSupportWithMessage } = useModalsContext()

    // getLimitsWarningCardProps can't translate (it's a util), so it tags each
    // item with a `kind` and we resolve the copy here — one place for every flow
    const itemText = (item: LimitsWarningItem): string => {
        switch (item.kind) {
            case 'limit-amount': {
                const amount = item.amount ?? ''
                if (item.flowType === 'onramp') {
                    return item.perTransaction
                        ? t('warningCard.addUpToPerTransaction', { amount })
                        : t('warningCard.addUpTo', { amount })
                }
                if (item.flowType === 'offramp') {
                    return item.perTransaction
                        ? t('warningCard.withdrawUpToPerTransaction', { amount })
                        : t('warningCard.withdrawUpTo', { amount })
                }
                return item.perTransaction
                    ? t('warningCard.payUpToPerTransaction', { amount })
                    : t('warningCard.payUpTo', { amount })
            }
            case 'reset-days':
                return t('warningCard.resetsInDays', { days: item.days ?? 0 })
            default:
                return item.text
        }
    }

    const heading = titleKind ? t(`warningCard.${titleKind}Title`) : title
    const content = (
        <div className="flex flex-col gap-2">
            <BulletList
                items={items.map((item, index) => (
                    <span key={index}>{itemText(item)}</span>
                ))}
            />
            {onIncreaseLimits ? (
                <>
                    <button
                        onClick={onIncreaseLimits}
                        disabled={isIncreaseLimitsLoading}
                        className="flex items-center gap-1"
                    >
                        <Icon name="plus-circle" size={16} />
                        <span className="font-semibold underline">
                            {isIncreaseLimitsLoading ? tCommon('loading') : t('increase.cta')}
                        </span>
                    </button>
                </>
            ) : showSupportLink ? (
                <>
                    {/* data-support-ask: this is the card's support action, so the
                            error Callout must not add a second "Contact support" link */}
                    <button
                        data-support-ask
                        onClick={() => openSupportWithMessage(LIMITS_COPY.SUPPORT_MESSAGE)}
                        className="flex items-center gap-1"
                    >
                        <Icon name="plus-circle" size={16} />
                        <span className="font-semibold underline">{t('needHigherLimits')}</span>
                    </button>
                </>
            ) : null}
        </div>
    )

    return type === 'error' ? (
        <div role="alert" className={className}>
            <CenteredStatusCard title={heading} mascot={false}>
                {content}
            </CenteredStatusCard>
        </div>
    ) : (
        <Callout priority="attention" hideIcon title={heading} className={className}>
            {content}
        </Callout>
    )
}
