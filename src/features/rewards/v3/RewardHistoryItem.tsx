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

/**
 * one reward: why on the first line, its one badge alone on the second, the amount earned trailing
 * (TransactionCard's shape), and under the amount the last day to spend what is left of it. "Earned last
 * season" sums many lots, so it has no day
 */
export function RewardHistoryItem({ row, onExplain, position, 'data-testid': testId }: RewardHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money, lastUsableDay } = useRewardsFormat()
    const badge = row.state && rewardBadge(row.state, row.partlySpent)
    const explainer = row.state && rewardExplainer(row.state)
    const title =
        row.reason.key === 'reasonInvite' ? t(row.reason.key, { handle: row.reason.handle }) : t(row.reason.key)

    return (
        <ListItem
            data-testid={testId}
            position={position}
            title={
                badge ? (
                    title
                ) : (
                    // a record with no badge: an invisible copy of the two lines sets the row's height, so every
                    // history row is the same size in every locale, and the title sits centred over it, level
                    // with the amount. the copy mirrors ListItem's title and body lines
                    <div className="grid items-center">
                        <span className="col-start-1 row-start-1 break-words hyphens-auto">{title}</span>
                        <div aria-hidden className="invisible col-start-1 row-start-1 flex flex-col gap-0.5">
                            <span>{'\u00A0'}</span>
                            <div className="text-body-s">
                                <Badge status="neutral" customText={'\u00A0'} />
                            </div>
                        </div>
                    </div>
                )
            }
            body={badge && <Badge status={badge.status} customText={t(badge.key)} />}
            trailing={
                <div className="flex flex-col items-end">
                    <span className="text-body-m-semibold">{money(row.amountUsd)}</span>
                    {row.expiresAt && (
                        <span className="text-body-s text-foreground-secondary">
                            {t('expires', {
                                part: 'all',
                                amount: money(row.amountUsd),
                                day: lastUsableDay(row.expiresAt),
                            })}
                        </span>
                    )}
                </div>
            }
            onClick={explainer ? () => onExplain(row, explainer) : undefined}
        />
    )
}
