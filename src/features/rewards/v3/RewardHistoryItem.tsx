'use client'

import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import Badge from '@/components/Global/Badges/Badge'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { rewardBadge, rewardExplainer, type RewardHistoryRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardHistoryItemProps {
    row: RewardHistoryRow
    /** opens the sheet behind a waiting or refused row; a row with nothing behind it takes no tap */
    onExplain: (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => void
    /** ListGroup sets it, so the rows share borders instead of doubling them */
    position?: CardPosition
    'data-testid'?: string
}

/** one reward: why on the first line, its one badge alone on the second, the amount trailing (TransactionCard's shape) */
export function RewardHistoryItem({ row, onExplain, position, 'data-testid': testId }: RewardHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money } = useRewardsFormat()
    const badge = rewardBadge(row.state)
    const explainer = rewardExplainer(row.state)

    return (
        <ListItem
            data-testid={testId}
            position={position}
            title={
                row.reason.key === 'reasonInvite' ? t(row.reason.key, { handle: row.reason.handle }) : t(row.reason.key)
            }
            body={<Badge status={badge.status} customText={t(badge.key)} />}
            trailing={<span className="text-body-m-semibold">{money(row.amountUsd)}</span>}
            onClick={explainer ? () => onExplain(row, explainer) : undefined}
        />
    )
}
