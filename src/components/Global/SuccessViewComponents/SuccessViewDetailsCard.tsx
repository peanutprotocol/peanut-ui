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
        <Card className={twMerge('p-6', className)}>
            <div className="flex items-start gap-3">
                <IconBubble
                    {...CONCEPT_ICONS.sendLink}
                    size="m"
                    className={twMerge('shrink-0', status === 'completed' && 'app-success')}
                />
                <div className="space-y-1 min-w-0 flex-1">
                    {/* the badge shares only the title row, so the amount below gets the full column width */}
                    <div className="flex items-center justify-between gap-2">
                        <h1 className="text-heading-card">{title}</h1>
                        {status && <Badge status={status} className="shrink-0" />}
                    </div>
                    {/* no space after the $: a space is a break point; step to heading-m below xs so long amounts fit p-6 on 320px */}
                    {amountDisplay && (
                        <h2 className="text-heading-m whitespace-nowrap tabular-nums xs:text-heading-l">
                            ${amountDisplay}
                        </h2>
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
