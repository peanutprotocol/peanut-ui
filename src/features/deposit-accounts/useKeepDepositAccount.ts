'use client'

import { useToast } from '@/components/0_Bruddle/Toast'
import { useAuth } from '@/context/authContext'
import { keepDepositAccount, type DepositAccountsSnapshot } from '@/services/deposit-accounts'
import { formatEffectiveDate } from '@/utils/format.utils'
import { captureException } from '@sentry/nextjs'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale } from 'next-intl'
import { useDepositAccountCopy } from './useDepositAccountCopy'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from './useDepositAccounts'

/**
 * Keep an account that is about to close, and say until when as soon as the API confirms it. The toasts are here
 * and not at the button, because the line with the button is gone by then.
 */
export function useKeepDepositAccount(id: string) {
    const { userId } = useAuth()
    const queryClient = useQueryClient()
    const toast = useToast()
    const { t } = useDepositAccountCopy()
    const locale = useLocale()
    return useMutation({
        mutationFn: () => keepDepositAccount(id),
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
                            row.id === id
                                ? {
                                      ...row,
                                      closing: {
                                          reason: 'unused',
                                          ...row.closing,
                                          closesAt,
                                          canKeep: false,
                                          kept: true,
                                      },
                                  }
                                : row
                        ),
                    }
            )
            toast.success(t('details.closingKept', { day: formatEffectiveDate(closesAt, locale) ?? '' }))
        },
        onError: (error) => {
            captureException(error)
            toast.error(t('details.closingKeepError'))
        },
        // a refusal means our answer is old, so read it again either way
        onSettled: () => queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY }),
    })
}
