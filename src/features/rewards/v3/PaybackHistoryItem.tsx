'use client'

import { useRouter } from 'next/navigation'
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

/** a payment Rewards paid back: what Rewards did to which payment on the first line, its money-movement badge below, a tap opens its receipt */
export function PaybackHistoryItem({ row, position, 'data-testid': testId }: PaybackHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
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
            position={position}
            // the title says what the amount is: Rewards paying back a payment, not the payment and not a reward earned
            title={t(row.state === 'PAID' ? 'paybackPaid' : 'paybackPending', { kind: row.paymentKind })}
            // a payback is a money movement: the Badge default words (design.md status words), not the reward words
            body={<Badge status={row.state === 'PAID' ? 'completed' : 'pending'} />}
            trailing={<span className="text-body-m-semibold">{money(row.amountUsd)}</span>}
            onClick={openReceipt}
        />
    )
}
