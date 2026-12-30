'use client'

import { useAuth } from '@/context/authContext'
import { orderExtraAccount, renewDepositAccount, type DepositAccountsSnapshot } from '@/services/deposit-accounts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import {
    accountOrderKey,
    accountOrderStep,
    paymentFor,
    type AccountOrderAnswer,
    type AccountOrderPayment,
    type AccountOrderStep,
} from './accountOrder'
import type { DepositAccountView, DepositCorridor, ExtraAccountPayment } from './types'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from './useDepositAccounts'

/** Waiting is done on the accounts read: the call itself takes only ten asks a minute. */
export const ACCOUNT_READ_POLL_MS = 5_000

export interface AccountOrder {
    step: AccountOrderStep
    /** the charge to pay, once the call answered with it */
    payment?: AccountOrderPayment
    /** what goes back, where the payment came back: it can be more or less than the price */
    refundUsd?: number
    isAsking: boolean
    error: unknown
    /** asks the call; it never makes a second charge for the same period */
    ask: () => void
    /** reads where the payment stands */
    readAccounts: () => void
}

/**
 * One paid period of an account, through the API's one call: ask, pay the charge it answers with, wait on the
 * accounts read until the money is booked, and ask once more, which opens the account. The API finishes it alone
 * when the app is closed, so the read can know the result first (`accountOrderStep`).
 */
export function useAccountOrder({
    corridor,
    account,
    payments,
}: {
    corridor: DepositCorridor
    /** the account the user holds, when the payment is for more months of it */
    account?: Pick<DepositAccountView, 'id'>
    payments: readonly ExtraAccountPayment[]
}): AccountOrder {
    const { userId } = useAuth()
    const queryClient = useQueryClient()
    const accountId = account?.id
    const listed = paymentFor(payments, corridor, account)

    const query = useQuery<AccountOrderAnswer>({
        queryKey: accountOrderKey(userId, accountId ?? corridor),
        queryFn: () => (accountId ? renewDepositAccount(accountId) : orderExtraAccount(corridor)),
        // Only a tap starts a payment. One that already goes on is picked up again by itself.
        enabled: !!userId && (listed?.status === 'confirming' || listed?.status === 'opening'),
        staleTime: Infinity,
        gcTime: 0,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
    })
    const { data: answer, refetch } = query
    // An answer is about this visit. The next one starts from the offer, or from what the accounts read lists.
    useEffect(
        () => () => queryClient.removeQueries({ queryKey: accountOrderKey(userId, accountId ?? corridor) }),
        [queryClient, userId, accountId, corridor]
    )
    const step = accountOrderStep(answer, listed)
    const ask = useCallback(() => void refetch(), [refetch])
    const readAccounts = useCallback(
        () => void queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY }),
        [queryClient]
    )

    // the money is booked: one more ask opens the account now, instead of within the API's next pass
    const askedFor = useRef<string>(undefined)
    const booked = listed?.status === 'opening' ? listed.chargeId : undefined
    const askedToPay = answer?.outcome === 'payment_required' && answer.payment?.chargeId === booked
    useEffect(() => {
        if (!booked || !askedToPay || askedFor.current === booked) return
        askedFor.current = booked
        ask()
    }, [booked, askedToPay, ask])

    const paidUntil = answer && 'paidUntil' in answer ? answer.paidUntil : undefined
    useEffect(() => {
        if (step === 'offer' || step === 'pay') return
        // the answer is the proof: the read that follows can fail, and must not ask for the same money again
        if (step === 'done' && accountId && paidUntil) {
            queryClient.setQueryData<DepositAccountsSnapshot>(
                [...DEPOSIT_ACCOUNTS_QUERY_KEY, userId],
                (held) =>
                    held && {
                        ...held,
                        accounts: held.accounts.map((row) =>
                            row.id === accountId ? { ...row, paid: { until: paidUntil } } : row
                        ),
                    }
            )
        }
        readAccounts()
        if (step !== 'opening' && step !== 'checking') return
        const timer = setInterval(readAccounts, ACCOUNT_READ_POLL_MS)
        return () => clearInterval(timer)
    }, [step, accountId, paidUntil, userId, queryClient, readAccounts])

    const comesBack = step === 'refund_owed' || step === 'refunded'
    return {
        step,
        payment: answer?.payment,
        refundUsd: comesBack ? (listed?.amountUsd ?? answer?.payment?.amountUsd) : undefined,
        isAsking: query.isFetching,
        error: query.error,
        ask,
        readAccounts,
    }
}
