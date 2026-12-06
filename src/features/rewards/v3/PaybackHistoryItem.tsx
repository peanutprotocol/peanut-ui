'use client'

import { useRouter } from 'next/navigation'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { resolveInAppNavigation } from '@/utils/native-routes'
import { paybackReceiptPath, type PaybackHistoryRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface PaybackHistoryItemProps {
    row: PaybackHistoryRow
    'data-testid'?: string
}

/** a payment Rewards paid back: the payment on the first line, paid back or on its way below, a tap opens its receipt */
export function PaybackHistoryItem({ row, 'data-testid': testId }: PaybackHistoryItemProps) {
    const t = useAppTranslations('referralRewards')
    const router = useRouter()
    const { money } = useRewardsFormat()

    const openReceipt = () => {
        // native has no /receipt/<id> page: the mapper sends it to the client receipt route
        const target = resolveInAppNavigation(paybackReceiptPath(row))
        if (target?.kind === 'push') router.push(target.path)
    }

    return (
        <ListItem
            data-testid={testId}
            title={t(row.paymentKind === 'QR_PAY' ? 'paybackQr' : 'paybackCard')}
            body={t(row.state === 'PAID' ? 'paybackPaid' : 'paybackOnItsWay')}
            trailing={<span className="text-body-m-semibold">{money(row.amountUsd)}</span>}
            onClick={openReceipt}
        />
    )
}
