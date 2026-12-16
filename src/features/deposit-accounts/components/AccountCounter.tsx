'use client'

import Badge from '@/components/Global/Badges/Badge'
import MoreInfo from '@/components/Global/MoreInfo'
import { useTranslations } from 'next-intl'

export function AccountCounter({ used, cap }: { used: number; cap: number }) {
    const t = useTranslations('depositAccounts.list')
    return (
        <span className="flex shrink-0 items-center gap-1" data-testid="account-counter">
            <Badge
                status="neutral"
                customText={used > cap ? t('accountCounterOverCap', { used }) : t('accountCounter', { used, cap })}
            />
            <MoreInfo text={t('accountLimitWhy')} aria-label={t('accountLimitWhyLabel')} />
        </span>
    )
}
