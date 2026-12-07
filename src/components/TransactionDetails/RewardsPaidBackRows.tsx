'use client'

import { useTranslations } from 'next-intl'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { DataRowGroup } from '@/components/0_Bruddle/DataRowGroup'
import Badge from '@/components/Global/Badges/Badge'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { formatBankAmount } from '@/utils/currency'
import type { RewardsPaidBackView } from '@/utils/history.utils'

const usd = (cents: number) => formatBankAmount(cents / 100, 'USD')
// half-up to the cent as formatBankAmount rounds: 2.505 * 100 is 250.49999999999997 in floating point, so trim that first
const toCents = (amountUsd: number) => Math.round(Number((amountUsd * 100).toPrecision(12)))

/**
 * how a card or QR payment was paid, after Rewards paid part of it back (model A, TASK-25308): the Total, then what
 * Rewards paid back and the balance spent, with no minus signs (Kush, 7 Dec 2026). until the USDC lands the Rewards part
 * wears a Pending badge and the balance part is hidden: the balance paid the whole charge, and a pending payback can
 * still be cancelled (Kush K5, 7 Dec 2026)
 */
export function RewardsPaidBackRows({ paidBack, paymentUsd }: { paidBack: RewardsPaidBackView; paymentUsd: number }) {
    const t = useAppTranslations('referralRewards')
    const tWithdraw = useTranslations('withdraw')
    const pending = paidBack.state === 'PENDING'
    // both parts round to the cent before the subtraction, so the two Spent rows add up to the Total row exactly
    const totalCents = toCents(paymentUsd)
    const rewardsCents = toCents(paidBack.amountUsd)
    // a payment with no USD amount has nothing to split: the receipt says only what Rewards spent
    const hasTotal = totalCents >= rewardsCents

    return (
        <>
            {/* the Total is its own group; the two parts that add up to it are the next one (Konrad's review, TASK-25297) */}
            {hasTotal && (
                <DataRowGroup>
                    <DataRow label={tWithdraw('confirm.youPay')} value={usd(totalCents)} />
                </DataRowGroup>
            )}
            <DataRowGroup>
                <DataRow
                    label={t('paidBackFromRewards')}
                    value={
                        pending ? (
                            <span className="flex items-center gap-2">
                                <Badge status="pending" />
                                <span>{usd(rewardsCents)}</span>
                            </span>
                        ) : (
                            usd(rewardsCents)
                        )
                    }
                />
                {hasTotal && !pending && (
                    <DataRow label={t('spentFromBalance')} value={usd(totalCents - rewardsCents)} />
                )}
            </DataRowGroup>
        </>
    )
}
