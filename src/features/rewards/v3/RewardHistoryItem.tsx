'use client'

import { useId } from 'react'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import Badge from '@/components/Global/Badges/Badge'
import { Icon } from '@/components/Global/Icons/Icon'
import { Tooltip } from '@/components/Tooltip'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { rewardBadge, rewardExplainer, unlockTiming, type RewardHistoryRow } from './rewardsView'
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
 * one reward: why on the first line, its one badge (with tooltip for on-the-way and pending) on the second,
 * the amount earned trailing (TransactionCard's shape), and under the amount either the last day to spend it
 * or when it is ready
 */
export function RewardHistoryItem({ row, onExplain, position, 'data-testid': testId }: RewardHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money, localCalendarDay, lastUsableDay } = useRewardsFormat()
    const tooltipId = useId()
    const badge = rewardBadge(row.state, row.partlySpent)
    const explainer = rewardExplainer(row.state)
    const title =
        row.reason.key === 'reasonInvite' ? t(row.reason.key, { handle: row.reason.handle }) : t(row.reason.key)
    const tooltipText =
        row.state === 'LOCKED' ? t('unlockingTooltip') : row.state === 'IN_REVIEW' ? t('pendingTooltip') : null

    let trailingSublabel: string | null = null
    if (row.expiresAt) {
        trailingSublabel = t('expires', {
            part: 'all',
            amount: money(row.amountUsd),
            day: lastUsableDay(row.expiresAt),
        })
    } else if (row.unlocksAt) {
        const timing = unlockTiming(row.unlocksAt, Date.now())
        trailingSublabel =
            timing.kind === 'tomorrow'
                ? t('unlocksTomorrow')
                : timing.kind === 'day'
                  ? t('unlocksOnDay', { day: localCalendarDay(timing.at) })
                  : t('unlocksSoon')
    }

    return (
        <ListItem
            data-testid={testId}
            position={position}
            title={title}
            body={
                <span className="inline-flex items-center gap-1">
                    <Badge status={badge.status} customText={t(badge.key)} />
                    {tooltipText && (
                        <Tooltip
                            content={tooltipText}
                            position="top"
                            triggerTestId={`reward-history-tooltip-${row.id}`}
                            id={tooltipId}
                        >
                            {/* 16px icon stays visually compact; pseudo-element expands hit area to 44x44px */}
                            <button
                                type="button"
                                aria-label={t(badge.key)}
                                aria-describedby={tooltipId}
                                className="relative inline-flex items-center justify-center rounded-sm text-foreground-primary after:absolute after:-inset-3.5 focus-visible:outline-[3px] focus-visible:outline-action-focus"
                            >
                                <Icon name="info" size={16} />
                            </button>
                        </Tooltip>
                    )}
                </span>
            }
            trailing={
                <div className="flex flex-col items-end">
                    <span className="text-body-m-semibold">{money(row.amountUsd)}</span>
                    {trailingSublabel && (
                        <span className="text-body-s text-foreground-secondary">{trailingSublabel}</span>
                    )}
                </div>
            }
            onClick={explainer ? () => onExplain(row, explainer) : undefined}
        />
    )
}
