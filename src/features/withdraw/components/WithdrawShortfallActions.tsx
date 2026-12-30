'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { formatBankAmount } from '@/utils/currency'
import { spendableBalanceOffer } from '../amount-validation'
import { useContinueAfterBalance } from './useContinueAfterBalance'

/** A withdrawal larger than the balance (TASK-25467): what the step offers instead of its own button. */
export type WithdrawShortfall = {
    /** what is missing, in dollars; undefined while the live balance loads */
    gapUsd: number | undefined
    /** opens the add-money drawer */
    onAdd: () => void
    /** the balance "Withdraw $X" fills, in dollars; under a cent offers nothing */
    balanceUsd: number
    /** what the bank gets of that balance, formatted: the button names it in place of the balance */
    bankGets?: string
    /** the typed amount fits the balance and only the fee is missing: "Withdraw $<balance>" leads */
    feeOnly?: boolean
    onWithdrawBalance: () => void
    /** "I've sent the transfer": the step waits for it with its own button off */
    bankSent: { usd: number | null } | undefined
    /** reached from Send, so the copy says send */
    isFromSendFlow: boolean
    drawer: ReactNode
}

/**
 * Kush, 2026-11-27: "Add $X" (the gap) is the primary and "Withdraw $<balance>" the secondary; they swap
 * when only the fee is missing. After a
 * bank transfer the step's own button comes back, off until the money lands, under the "on its way"
 * note. Without a shortfall the step's button renders as it is.
 */
export function WithdrawShortfallActions({
    shortfall,
    isPricePending = false,
    editCount,
    onContinue,
    children,
}: {
    shortfall?: WithdrawShortfall
    /** the filled balance is still being priced: the one tap continues once it is */
    isPricePending?: boolean
    /** counts what the user types into the field: an edit after the one tap cancels it */
    editCount?: number
    /** an amount step's own continue: "Withdraw $<balance>" fills and runs it in one tap. Left out on a review. */
    onContinue?: () => void
    children: ReactNode
}) {
    const t = useTranslations('withdraw')
    const tAdd = useTranslations('addMoney')
    const tCard = useTranslations('card.addMoney')
    const continueAfterFill = useContinueAfterBalance(!!shortfall || isPricePending, onContinue, editCount)
    if (!shortfall) return <>{children}</>
    const { gapUsd, bankSent } = shortfall
    // floored like the balance row, so the label never claims more than the wallet holds
    const balance = spendableBalanceOffer(shortfall.balanceUsd, 0) ?? 0
    const balanceLeads = !!shortfall.feeOnly && balance > 0
    // keyed: a swap moves the buttons, it does not remount them
    const add = (
        <Button
            key="add"
            variant={balanceLeads ? 'secondary' : 'primary'}
            className="w-full"
            icon="arrow-down"
            onClick={shortfall.onAdd}
            data-testid="withdraw-add-money"
        >
            {gapUsd ? tAdd('addAmount', { amount: formatBankAmount(gapUsd, 'USD') }) : tAdd('title')}
        </Button>
    )
    const spend = balance > 0 && (
        <Button
            key="spend"
            variant={balanceLeads ? 'primary' : 'secondary'}
            className="w-full"
            onClick={() => {
                shortfall.onWithdrawBalance()
                continueAfterFill()
            }}
            data-testid="withdraw-balance"
        >
            {t(shortfall.isFromSendFlow ? 'sendBalance' : 'withdrawBalance', {
                amount: shortfall.bankGets ?? formatBankAmount(balance, 'USD'),
            })}
        </Button>
    )
    return (
        <>
            {bankSent && (
                <Callout priority="info" className="w-full" data-testid="withdraw-add-money-bank-sent">
                    {bankSent.usd
                        ? tCard('bankSentPending', { amount: formatBankAmount(bankSent.usd, 'USD') })
                        : tCard('bankSentPendingNoAmount')}
                </Callout>
            )}
            {bankSent ? (
                // the tertiary sits gap-6 under the primary (design.md tertiary CTA)
                <div className="flex w-full flex-col items-center gap-6">
                    {children}
                    <LinkButton onClick={shortfall.onAdd} data-testid="withdraw-add-money-another-way">
                        {tAdd('anotherWay')}
                    </LinkButton>
                </div>
            ) : (
                <div className="flex w-full flex-col gap-4">{balanceLeads ? [spend, add] : [add, spend]}</div>
            )}
            {shortfall.drawer}
        </>
    )
}
