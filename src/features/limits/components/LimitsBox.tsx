'use client'

import Card from '@/components/Global/Card'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { getFlagUrlForCurrency } from '../utils'

export interface LimitsBoxRow {
    key: string
    label: string
    amount: string
}

/** The Limits box: the currency's flag, header, and one row per limit or payment kind it covers. */
export default function LimitsBox({
    currency,
    rows,
    header,
    footer,
}: {
    currency: string
    rows: LimitsBoxRow[]
    /** Optional header override; defaults to "{currency} left this month" */
    header?: string
    /** Optional status banner or action control below the limit rows */
    footer?: ReactNode
}) {
    const t = useTranslations('limits.provider')
    const flagUrl = getFlagUrlForCurrency(currency)
    return (
        <Card position="solo" className="space-y-3">
            <div className="flex items-center gap-2">
                {flagUrl && (
                    <Image
                        src={flagUrl}
                        alt={currency}
                        width={24}
                        height={24}
                        className="size-5 rounded-full object-cover"
                    />
                )}
                <span className="text-body-xs text-foreground-secondary">
                    {header ?? t('leftThisMonth', { asset: currency })}
                </span>
            </div>
            {rows.map((row) => (
                <div key={row.key} className="flex items-center justify-between text-body-s">
                    <span className="text-foreground-secondary">{row.label}</span>
                    <span className="font-medium text-foreground-primary">{row.amount}</span>
                </div>
            ))}
            {footer}
        </Card>
    )
}
