'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { useAuth } from '@/context/authContext'
import { keepDepositAccount, type DepositAccountsSnapshot } from '@/services/deposit-accounts'
import { formatEffectiveDate } from '@/utils/format.utils'
import { captureException } from '@sentry/nextjs'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import type { DepositAccountView } from '../types'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '../useDepositAccounts'
import { useDepositAccountCopy } from '../useDepositAccountCopy'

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
    const { userId } = useAuth()
    const queryClient = useQueryClient()
    const keep = useMutation({
        mutationFn: () => keepDepositAccount(account.id),
        // the answer is the proof: the read that follows can fail, and must not bring the old day back
        onSuccess: async (closesAt) => {
            const queryKey = [...DEPOSIT_ACCOUNTS_QUERY_KEY, userId]
            await queryClient.cancelQueries({ queryKey })
            queryClient.setQueryData<DepositAccountsSnapshot>(
                queryKey,
                (held) =>
                    held && {
                        ...held,
                        accounts: held.accounts.map((row) =>
                            row.id === account.id ? { ...row, closing: { closesAt, canKeep: false, kept: true } } : row
                        ),
                    }
            )
        },
        onError: (error) => captureException(error),
        // a refusal means our answer is old, so read it again either way
        onSettled: () => queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY }),
    })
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
