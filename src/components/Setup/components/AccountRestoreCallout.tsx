'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { Callout } from '@/components/0_Bruddle/Callout'
import type { AccountRestoreNotice } from '@/features/setup/account-restore'

/**
 * What a log-in screen says about a deleted account it found (TASK-26084): until when it can be restored, why the
 * restore did not go through, or that it is deleted for good. The deadline shows as a local date, without a time.
 */
export function AccountRestoreCallout({
    notice,
    deadline,
    className,
}: {
    notice: AccountRestoreNotice
    deadline: string | null
    className?: string
}) {
    const t = useTranslations('setup.passkey')
    const format = useFormatter()
    const date = deadline ? format.dateTime(new Date(deadline), { year: 'numeric', month: 'long', day: 'numeric' }) : ''
    return (
        <Callout
            priority={notice === 'restorable' ? 'info' : 'error'}
            className={className}
            data-testid="account-deleted"
        >
            {notice === 'restorable'
                ? t('accountRestorable', { deadline: date })
                : notice === 'restore-failed'
                  ? t('restoreFailed')
                  : notice === 'expired'
                    ? t('restoreExpired')
                    : t('accountDeleted')}
        </Callout>
    )
}
