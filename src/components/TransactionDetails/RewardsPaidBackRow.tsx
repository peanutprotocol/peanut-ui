'use client'

import { DataRow } from '@/components/0_Bruddle/DataRow'
import Badge from '@/components/Global/Badges/Badge'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { formatBankAmount } from '@/utils/currency'
import type { RewardsPaidBackView } from '@/utils/history.utils'

// half-up to the cent as formatBankAmount rounds: 2.505 * 100 is 250.49999999999997 in floating point, so trim that first
const toCents = (amountUsd: number) => Math.round(Number((amountUsd * 100).toPrecision(12)))

/**
 * what Rewards paid back on a card or QR payment (model A, TASK-25308): one "Rewards" row with the amount, as in the
 * mockup (Konrad's review, 8 Dec 2026). until the USDC lands it wears a Pending badge: a pending payback can still be
 * cancelled (Kush K5, 7 Dec 2026)
 */
export function RewardsPaidBackRow({ paidBack }: { paidBack: RewardsPaidBackView }) {
    const t = useAppTranslations('referralRewards')
    const amount = t('paidBackAmount', { amount: formatBankAmount(toCents(paidBack.amountUsd) / 100, 'USD') })

    return (
        <DataRow
            label={t('paidBackFromRewards')}
            value={
                paidBack.state === 'PENDING' ? (
                    <span className="flex items-center gap-2">
                        <Badge status="pending" />
                        <span>{amount}</span>
                    </span>
                ) : (
                    amount
                )
            }
        />
    )
}
