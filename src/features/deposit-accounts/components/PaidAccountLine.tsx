'use client'

import { useLocale } from 'next-intl'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { formatBankAmount } from '@/utils/currency'
import { formatEffectiveDate } from '@/utils/format.utils'
import type { DepositAccountView } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'

/**
 * Until when an account is paid and, in its last two weeks, the way to more months. The email tells its owner; this
 * is only where they can act on it, so it is the last line of the screen, as the day an unused account pauses.
 */
export function PaidAccountLine({
    paid,
    onRenew,
}: {
    paid: NonNullable<DepositAccountView['paid']>
    onRenew?: () => void
}) {
    const { t } = useDepositAccountCopy()
    const day = formatEffectiveDate(paid.until, useLocale()) ?? ''
    return (
        <div
            className="flex items-center justify-center gap-2 text-body-xs text-foreground-secondary"
            data-testid="deposit-account-paid"
        >
            <span>{t(paid.staysFree ? 'details.paidStaysFree' : 'details.paidUntil', { day })}</span>
            {paid.renewal && onRenew && (
                <>
                    <span aria-hidden>·</span>
                    <LinkButton onClick={onRenew}>
                        {t('details.renewLine', { price: formatBankAmount(paid.renewal.priceUsd, 'USD') })}
                    </LinkButton>
                </>
            )}
        </div>
    )
}
