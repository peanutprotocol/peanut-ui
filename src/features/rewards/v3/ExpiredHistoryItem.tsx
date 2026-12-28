'use client'

import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { ExpiredHistoryRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface ExpiredHistoryItemProps {
    row: ExpiredHistoryRow
    /** ListGroup sets it, so the rows share borders instead of doubling them */
    position?: CardPosition
    'data-testid'?: string
}

/** unused portion of an expired reward, shown as a negative dated transaction in Rewards history */
export function ExpiredHistoryItem({ row, position, 'data-testid': testId }: ExpiredHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { compactMoney } = useRewardsFormat()

    return (
        <ListItem
            data-testid={testId}
            position={position}
            leading={<IconBubble {...CONCEPT_ICONS.rewards} size="s" />}
            title={t('historyExpiredTitle')}
            body={t('historyExpiredBody')}
            trailing={<span className="text-body-m-semibold">{`−${compactMoney(row.amountUsd)}`}</span>}
        />
    )
}
