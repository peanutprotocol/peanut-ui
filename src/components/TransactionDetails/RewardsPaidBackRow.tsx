'use client'

import { DataRow } from '@/components/0_Bruddle/DataRow'
import Badge from '@/components/Global/Badges/Badge'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { formatBankAmount } from '@/utils/currency'
import type { RewardsPaidBackView } from '@/utils/history.utils'

/** what Rewards paid back on a card or QR payment, after it (model A, TASK-25308); a Pending badge until the USDC lands */
export function RewardsPaidBackRow({ paidBack }: { paidBack: RewardsPaidBackView }) {
    const t = useAppTranslations('referralRewards')
    const amount = formatBankAmount(paidBack.amountUsd, 'USD')

    return (
        <DataRow
            label={t('paidBackFromRewards')}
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
