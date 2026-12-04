'use client'

import { useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { formatUnits } from 'viem'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { PEANUT_WALLET_TOKEN_DECIMALS } from '@/constants/zerodev.consts'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'
import { useWallet } from '@/hooks/wallet/useWallet'
import { formatBankAmount } from '@/utils/currency'
import { trackReceiptAction } from './receipt-action-analytics'
import { parseCents } from './transaction-details.utils'
import { type TransactionDetails } from './transactionTransformer'

function declinedAmountUsd(transaction: TransactionDetails): number {
    const raw = typeof transaction.amount === 'bigint' ? Number(transaction.amount) : Number(transaction.amount)
    if (Number.isFinite(raw) && raw > 0) return Math.abs(raw)
    const authCents = parseCents(transaction.extraDataForDrawer?.cardPayment?.authAmount)
    if (authCents != null && authCents > 0) return Math.abs(authCents) / 100
    return 0
}

/**
 * Primary CTA for a card payment declined for low balance (TASK-25687): opens
 * the shared add-money-in-place drawer sized to the shortfall so the user can
 * top up without leaving the receipt. Mounted only for low-balance card
 * declines so other receipts carry no wallet/readiness overhead.
 */
export function ReceiptAddMoneyAction({
    transaction,
    nested,
    onOpenChange,
}: {
    transaction: TransactionDetails
    nested: boolean
    onOpenChange?: (open: boolean) => void
}) {
    const tAdd = useTranslations('addMoney')
    const tCard = useTranslations('card.addMoney')
    const { availableSpendableBalance, isSpendableBalanceReady, isSpendableBalanceSettled } = useWallet()

    const liveSpendableUsd =
        isSpendableBalanceReady && availableSpendableBalance !== undefined
            ? Number(formatUnits(availableSpendableBalance, PEANUT_WALLET_TOKEN_DECIMALS))
            : undefined
    const targetUsd = declinedAmountUsd(transaction)

    const addMoney = useAddMoneyAction({
        place: 'card_decline',
        targetUsd,
        spendableUsd: liveSpendableUsd,
        balanceSettled: isSpendableBalanceSettled,
        step: transaction.id,
        urlState: {},
        nested,
    })

    useEffect(() => {
        onOpenChange?.(addMoney.isOpen)
    }, [addMoney.isOpen, onOpenChange])

    useEffect(
        () => () => {
            onOpenChange?.(false)
        },
        [onOpenChange]
    )

    const kind = transaction.extraDataForDrawer?.kind
    const handleClick = () => {
        trackReceiptAction('add_money', 'primary', kind)
        addMoney.openAddMoney()
    }

    const label = addMoney.bankSent
        ? tAdd('anotherWay')
        : addMoney.gapUsd
          ? tAdd('addAmount', { amount: formatBankAmount(addMoney.gapUsd, 'USD') })
          : tAdd('title')

    return (
        <>
            {addMoney.bankSent && (
                <Callout priority="info" className="w-full" data-testid="receipt-add-money-bank-sent">
                    {addMoney.bankSent.usd
                        ? tCard('bankSentPending', { amount: formatBankAmount(addMoney.bankSent.usd, 'USD') })
                        : tCard('bankSentPendingNoAmount')}
                </Callout>
            )}
            <Button
                shadowSize="4"
                className="w-full"
                icon={addMoney.bankSent ? undefined : 'arrow-down'}
                onClick={handleClick}
                data-testid="receipt-add-money"
            >
                {label}
            </Button>
            {addMoney.drawer}
        </>
    )
}
