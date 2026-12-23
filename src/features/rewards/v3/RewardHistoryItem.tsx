'use client'

import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import Badge from '@/components/Global/Badges/Badge'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import { rewardExplainer, type RewardHistoryRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardHistoryItemProps {
    row: RewardHistoryRow
    /** opens the sheet behind a waiting or refused row; a row with nothing behind it takes no tap */
    onExplain: (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => void
    /** ListGroup sets it, so the rows share borders instead of doubling them */
    position?: CardPosition
    'data-testid'?: string
}

/**
 * one reward in transaction history style: friend avatar (or rewards bubble), handle (or reason),
 * status pill while waiting or refused (or "Invite reward" once approved), and compact signed amount
 */
export function RewardHistoryItem({ row, onExplain, position, 'data-testid': testId }: RewardHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { compactMoney } = useRewardsFormat()
    const explainer = rewardExplainer(row.state)
    const isInvite = row.reason.key === 'reasonInvite' || row.reason.key === 'reasonInviteNoFriend'
    const isWaiting = row.state === 'LOCKED' || row.state === 'IN_REVIEW'
    const isRefused = row.state === 'FORFEITED'

    const leading = row.friend ? (
        <UserAvatar
            person={personFrom({ username: row.friend.handle, avatarKey: row.friend.avatarKey })}
            size="s"
            decorative
        />
    ) : (
        <IconBubble {...CONCEPT_ICONS.rewards} size="s" />
    )

    const title = row.friend
        ? row.friend.handle
        : row.reason.key === 'reasonInvite'
          ? row.reason.handle
          : t(row.reason.key)

    let body: React.ReactNode
    if (row.state === 'IN_REVIEW') {
        body = <Badge status="processing" customText={t('stateInReview')} />
    } else if (row.state === 'LOCKED') {
        body = <Badge status="pending" customText={t('stateLocked')} />
    } else if (isRefused) {
        body = <Badge status="failed" customText={t('stateForfeited')} />
    } else {
        body = isInvite ? t('historyInviteReward') : t('historyReward')
    }

    const trailing = isRefused ? (
        <span className="text-body-m-semibold text-foreground-secondary line-through">
            {compactMoney(row.refusedUsd)}
        </span>
    ) : isWaiting ? (
        <span className="text-body-m-semibold">{compactMoney(row.amountUsd)}</span>
    ) : (
        <span className="text-body-m-semibold">{`+${compactMoney(row.amountUsd)}`}</span>
    )

    return (
        <ListItem
            data-testid={testId}
            position={position}
            leading={leading}
            title={title}
            truncate={!!row.friend}
            body={body}
            trailing={trailing}
            onClick={explainer ? () => onExplain(row, explainer) : undefined}
        />
    )
}
