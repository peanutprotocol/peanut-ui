'use client'

import { useAuth } from '@/context/authContext'
import { pendingAccountCharge, subscribePendingChargeSend } from '@/features/payments/shared/utils/pending-charge-send'
import { apiErrorStatus, wireErrorCode } from '@/services/api-error'
import { orderExtraAccount, renewDepositAccount, type DepositAccountsSnapshot } from '@/services/deposit-accounts'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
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
/** Slower than that limit, for an answer the accounts read does not confirm. */
const RECHECK_ORDER_MS = 10_000

export interface AccountOrder {
    step: AccountOrderStep
    /** the charge to pay, once the call answered with it */
    payment?: AccountOrderPayment
    resumeChargeId?: string
    /** a charge this device sent money for, until its outcome is proven: no other charge may be paid before that */
    unresolvedChargeId?: string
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
    const readUnresolved = () => (userId ? pendingAccountCharge(userId, accountId ?? corridor) : undefined)
    const unresolvedChargeId = useSyncExternalStore(subscribePendingChargeSend, readUnresolved, () => undefined)
    // what this visit started with stays its charge until the order answers, also once its send is resolved
    const resumeChargeId = useMemo(readUnresolved, [userId, accountId, corridor])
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
    const step = accountOrderStep(answer, listed, resumeChargeId ?? unresolvedChargeId)
    const ask = useCallback(() => void refetch(), [refetch])
    const readAccounts = useCallback(
        () => void queryClient.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY }),
        [queryClient]
    )

    useEffect(() => {
        if (
            accountId &&
            apiErrorStatus(query.error) === 409 &&
            wireErrorCode(query.error) === 'DEPOSIT_ACCOUNT_NOT_RENEWABLE'
        )
            readAccounts()
    }, [accountId, query.error, readAccounts])

    // the money is booked: one more ask opens the account now, instead of within the API's next pass
    const askedFor = useRef<string>(undefined)
    const booked = listed?.status === 'opening' ? listed.chargeId : undefined
    const askedToPay = answer?.outcome === 'payment_required' && answer.payment?.chargeId === booked
    useEffect(() => {
        if (!booked || !askedToPay || askedFor.current === booked) return
        askedFor.current = booked
        ask()
    }, [booked, askedToPay, ask])

    // The read drops a payment that failed or was given up, by this device or another one. The answer would say for ever
    // that it is on its way, so ask again until it says something else or the read lists the payment.
    const confirming = answer?.payment?.status === 'confirming' ? answer.payment.chargeId : undefined
    const isUnconfirmed = !!confirming && listed?.chargeId !== confirming
    useEffect(() => {
        if (!isUnconfirmed || query.isFetching) return
        const timer = setTimeout(ask, RECHECK_ORDER_MS)
        return () => clearTimeout(timer)
    }, [isUnconfirmed, query.isFetching, ask])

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

    const refund = listed && listed.chargeId === answer?.payment?.chargeId ? listed : answer?.payment
    const comesBack = step === 'refund_owed' || step === 'refunded'
    return {
        step,
        payment: answer?.payment,
        resumeChargeId: !answer && step === 'pay' ? resumeChargeId : undefined,
        unresolvedChargeId,
        refundUsd: comesBack ? refund?.amountUsd : undefined,
        isAsking: query.isFetching,
        error: query.error,
        ask,
        readAccounts,
    }
}
