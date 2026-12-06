'use client'

import { DataRow } from '@/components/0_Bruddle/DataRow'
import Badge from '@/components/Global/Badges/Badge'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { formatBankAmount } from '@/utils/currency'
import type { RewardsPaidBackView } from '@/utils/history.utils'

/**
 * what Rewards paid back on a card or QR payment, after it (model A, TASK-25308). until the USDC lands the label
 * says "paying back" and the row wears a Pending badge: a reserved payback can still be cancelled
 */
export function RewardsPaidBackRow({ paidBack }: { paidBack: RewardsPaidBackView }) {
    const t = useAppTranslations('referralRewards')
    const amount = formatBankAmount(paidBack.amountUsd, 'USD')

    return (
        <DataRow
            label={t(paidBack.state === 'PAID' ? 'paidBackFromRewards' : 'payingBackFromRewards')}
            value={
                paidBack.state === 'PAID' ? (
                    amount
                ) : (
                    <span className="flex flex-col items-end gap-1">
                        <span>{amount}</span>
                        {/* the receipt header's pattern: completed is the base state with no badge, pending wears one */}
                        <Badge status="pending" />
                    </span>
                )
            }
        />
    )
}
