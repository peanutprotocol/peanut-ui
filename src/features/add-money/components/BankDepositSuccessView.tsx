'use client'

import { useEffect, useMemo } from 'react'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import PaymentSuccessView from '@/features/payments/shared/components/PaymentSuccessView'
import { formatBankAmount } from '@/utils/currency'
import type { HistoryEntry } from '@/utils/history.utils'
import { notifyHaptic } from '@/utils/haptics'

/**
 * The crypto deposit's success screen for a Bridge one-time transfer: "Added $X", the local amount under it, and the receipt
 * Activity shows for the same entry.
 */
export function BankDepositSuccessView({ entry, redirectTo }: { entry: HistoryEntry; redirectTo: string }) {
    const receipt = useMemo(() => mapTransactionDataForDrawer(entry).transactionDetails, [entry])
    const local = receipt.currency
    // PaymentSuccessView has no buzz of its own: sendMoney gives it on sends, and a bank deposit has no send
    useEffect(() => notifyHaptic('success'), [])
    return (
        <PaymentSuccessView
            type="DEPOSIT"
            usdAmount={receipt.amount.toString()}
            secondaryAmount={
                local && local.code.toUpperCase() !== 'USD'
                    ? formatBankAmount(local.amount, local.code.toUpperCase())
                    : undefined
            }
            transactionDetails={receipt}
            redirectTo={redirectTo}
        />
    )
}
