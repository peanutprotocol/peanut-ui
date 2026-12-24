import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { useAppHaptic } from '@/hooks/useAppHaptic'
import { Icon } from '@/components/Global/Icons/Icon'

export function ActivityHeading({ action }: { action?: ReactNode }) {
    const t = useTranslations('home.history')
    const { triggerHaptic } = useAppHaptic()
    return (
        <div className="relative flex items-center gap-1">
            <Link
                href="/history"
                className="flex min-h-11 items-center after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-[3px] focus-visible:after:outline-action-focus focus-visible:after:outline-solid"
                onClick={() => triggerHaptic()}
            >
                <h2 className="text-heading-card text-foreground-primary">{t('activity')}</h2>
                <span className="absolute right-0 flex size-10 items-center justify-center">
                    <Icon name="chevron-right" size={20} className="text-foreground-primary" />
                </span>
            </Link>
            {action}
        </div>
    )
}
