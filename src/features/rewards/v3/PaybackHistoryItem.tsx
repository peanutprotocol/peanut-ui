'use client'

import { useRouter } from 'next/navigation'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import Badge from '@/components/Global/Badges/Badge'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { resolveInAppNavigation } from '@/utils/native-routes'
import { paybackReceiptPath, type PaybackHistoryRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface PaybackHistoryItemProps {
    row: PaybackHistoryRow
    /** ListGroup sets it, so the rows share borders instead of doubling them */
    position?: CardPosition
    'data-testid'?: string
}

/** a card or QR payment Rewards paid back: transaction row matching main History, tapping opens its receipt */
export function PaybackHistoryItem({ row, position, 'data-testid': testId }: PaybackHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const router = useRouter()
    const { compactMoney } = useRewardsFormat()
    const isPaid = row.state === 'PAID'

    const openReceipt = () => {
        // native has no /receipt/<id> page: the mapper sends it to the client receipt route
        const target = resolveInAppNavigation(paybackReceiptPath(row))
        if (target?.kind === 'push') router.push(target.path)
    }

    return (
        <ListItem
            data-testid={testId}
            position={position}
            leading={<IconBubble {...CONCEPT_ICONS[row.paymentKind === 'QR_PAY' ? 'qrPay' : 'card']} size="s" />}
            title={t('historyPaybackTitle', { kind: row.paymentKind })}
            body={isPaid ? t('historyRewardsUsed') : <Badge status="pending" />}
            trailing={
                <span className="text-body-m-semibold">
                    {isPaid ? `−${compactMoney(row.amountUsd)}` : compactMoney(row.amountUsd)}
                </span>
            }
            onClick={openReceipt}
        />
    )
}
