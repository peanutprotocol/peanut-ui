'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import type { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { formatBankAmount } from '@/utils/currency'
import { useContinueAfterBalance } from './useContinueAfterBalance'

/**
 * A withdrawal the balance cannot cover (TASK-25467): "Add $X" for the gap leads and "Withdraw $<balance>"
 * follows (Kush, 2026-11-27); they swap when only the fee is missing. After "I've sent the transfer": the "on its way" note, the step's own button
 * (off until the money lands) and a link to add money another way. Not short: the step's own button alone.
 * Nothing here submits a withdrawal: on an amount step the secondary runs the step's own continue, which
 * leads to a review; on a review it only changes the amount and the review re-quotes it.
 */
export function WithdrawAddMoneyActions({
    short,
    addMoney,
    balanceUsd,
    bankGets,
    feeOnly = false,
    onSpendBalance,
    fromSendFlow = false,
    onContinue,
    testId,
    children,
}: {
    /** the step's own balance gate failed */
    short: boolean
    addMoney: ReturnType<typeof useAddMoneyAction>
    /** the balance the secondary offers, floored to the cent; undefined hides it (under the minimum, loading) */
    balanceUsd?: number
    /** what the bank gets of that balance, formatted: the secondary names it in place of the balance */
    bankGets?: string
    /** the typed amount fits the balance and only the fee is missing: the balance button leads */
    feeOnly?: boolean
    onSpendBalance?: (usd: number) => void
    fromSendFlow?: boolean
    /** an amount step's own continue: the secondary fills and runs it in one tap. Left out on a review. */
    onContinue?: () => void
    testId: string
    /** the step's own button */
    children: ReactNode
}) {
    const tAdd = useTranslations('addMoney')
    const tCard = useTranslations('card.addMoney')
    const bankSent = short ? addMoney.bankSent : undefined
    const continueAfterFill = useContinueAfterBalance(short, onContinue)
    const balanceLeads = feeOnly && balanceUsd !== undefined && !!onSpendBalance
    // keyed: a swap moves the buttons, it does not remount them
    const add = (
        <Button
            key="add"
            variant={balanceLeads ? 'secondary' : 'primary'}
            className="w-full"
            icon="arrow-down"
            onClick={addMoney.openAddMoney}
            data-testid={testId}
        >
            {addMoney.gapUsd ? tAdd('addAmount', { amount: formatBankAmount(addMoney.gapUsd, 'USD') }) : tAdd('title')}
        </Button>
    )
    const spend = balanceUsd !== undefined && onSpendBalance && (
        <Button
            key="spend"
            variant={balanceLeads ? 'primary' : 'secondary'}
            className="w-full"
            onClick={() => {
                onSpendBalance(balanceUsd)
                continueAfterFill()
            }}
            data-testid={`${testId}-spend-balance`}
        >
            {tAdd('spendBalance', {
                action: fromSendFlow ? 'send' : 'withdraw',
                amount: bankGets ?? formatBankAmount(balanceUsd, 'USD'),
            })}
        </Button>
    )

    return (
        <>
            {bankSent && (
                <Callout priority="info" className="w-full" data-testid={`${testId}-bank-sent`}>
                    {bankSent.usd
                        ? tCard('bankSentPending', { amount: formatBankAmount(bankSent.usd, 'USD') })
                        : tCard('bankSentPendingNoAmount')}
                </Callout>
            )}
            {/* the tertiary sits gap-6 under the primary (design.md tertiary CTA) */}
            <div className="flex w-full flex-col items-center gap-6">
                {short && !bankSent ? (
                    <div className="flex w-full flex-col gap-4">{balanceLeads ? [spend, add] : [add, spend]}</div>
                ) : (
                    children
                )}
                {bankSent && (
                    <LinkButton onClick={addMoney.openAddMoney} data-testid={`${testId}-another-way`}>
                        {tAdd('anotherWay')}
                    </LinkButton>
                )}
            </div>
            {addMoney.drawer}
        </>
    )
}
