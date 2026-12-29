'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { formatEffectiveDate } from '@/utils/format.utils'
import { useLocale } from 'next-intl'
import type { DepositAccountView } from '../types'
import { useDepositAccountCopy } from '../useDepositAccountCopy'
import { useKeepDepositAccount } from '../useKeepDepositAccount'

/**
 * The account closes on a date because no money ever arrived in it. Its owner
 * can keep it once: the notice then says until when. Only a payment ends it.
 */
export function AccountClosingNotice({
    account,
    closing,
}: {
    account: DepositAccountView
    closing: NonNullable<DepositAccountView['closing']>
}) {
    const { t } = useDepositAccountCopy()
    const locale = useLocale()
    const keep = useKeepDepositAccount(account.id)
    // an answer we lost can still have been kept: then the new date says it, and nothing failed
    const failed = keep.isError && closing.canKeep
    const title = t(closing.kept ? 'details.closingKeptTitle' : 'details.closingTitle', {
        currency: account.currency,
        day: formatEffectiveDate(closing.closesAt, locale) ?? '',
    })
    return (
        <Callout
            priority={failed ? 'error' : closing.kept ? 'info' : 'attention'}
            title={title}
            data-testid="deposit-account-closing"
            ctas={
                closing.canKeep && !keep.isPending
                    ? [{ label: t('details.closingKeep'), onClick: () => keep.mutate() }]
                    : undefined
            }
        >
            {t(failed ? 'details.closingKeepError' : closing.kept ? 'details.closingKeptBody' : 'details.closingBody')}
        </Callout>
    )
}
