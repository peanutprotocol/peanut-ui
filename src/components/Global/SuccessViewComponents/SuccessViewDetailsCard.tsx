import { Card } from '@/components/0_Bruddle/Card'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { twMerge } from '@/utils/tw'
import { useTranslations } from 'next-intl'
import React from 'react'
import Badge, { type StatusType } from '../Badges/Badge'

interface SuccessViewDetailsCardProps {
    title: string
    amountDisplay?: string
    description?: string
    status?: StatusType
    className?: string
}

export const SuccessViewDetailsCard: React.FC<SuccessViewDetailsCardProps> = ({
    title,
    amountDisplay,
    description,
    status = 'completed',
    className,
}) => {
    const t = useTranslations('global')
    return (
        // px-4 below 360px gives the text column 16px more on a 320px phone. only the
        // horizontal padding changes with width, so a caller's pt-* always wins
        <Card className={twMerge('px-4 py-6 min-[360px]:px-6', className)}>
            <div className="flex items-start gap-3">
                <IconBubble {...CONCEPT_ICONS.sendLink} size="m" className="shrink-0" />
                <div className="space-y-1 min-w-0 flex-1">
                    {/* the badge shares only the title row, so the amount below gets the full column width */}
                    <div className="flex items-center justify-between gap-2">
                        <h1 className="text-heading-card">{title}</h1>
                        {status && <Badge status={status} className="shrink-0" />}
                    </div>
                    {/* no space after the $: a space is a break point, and the amount must stay on one line */}
                    {amountDisplay && (
                        <h2 className="text-heading-l whitespace-nowrap tabular-nums">${amountDisplay}</h2>
                    )}
                    {description && (
                        <p className="line-clamp-3 text-body-s text-foreground-secondary">
                            {t('successViewDetailsCard.for', { description })}
                        </p>
                    )}
                </div>
            </div>
        </Card>
    )
}
