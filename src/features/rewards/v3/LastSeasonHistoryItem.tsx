'use client'

import { ListItem } from '@/components/0_Bruddle/ListItem'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import Badge from '@/components/Global/Badges/Badge'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { LastSeasonRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface LastSeasonHistoryItemProps {
    row: LastSeasonRow
    /** opens the breakdown sheet */
    onOpen: () => void
    /** ListGroup sets it, so the rows share borders instead of doubling them */
    position?: CardPosition
}

/**
 * the history's last row, in the same two-line slots as every history row: "Last season" and its one badge
 * on the left, the amount earned and one sentence on what is left on the right. a tap opens the breakdown
 */
export function LastSeasonHistoryItem({ row, onOpen, position }: LastSeasonHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money, lastUsableDay } = useRewardsFormat()
    const { badge, line } = row

    return (
        <ListItem
            data-testid="rewards-history-earned-last-season"
            position={position}
            title={
                badge ? (
                    t('lastSeason')
                ) : (
                    // a record with no badge: an invisible copy of the two lines sets the row's height, so every
                    // history row is the same size in every locale, and the title sits centred over it, level
                    // with the amount. the copy mirrors ListItem's title and body lines
                    <div className="grid items-center">
                        <span className="col-start-1 row-start-1 break-words hyphens-auto">{t('lastSeason')}</span>
                        <div aria-hidden className="invisible col-start-1 row-start-1 flex flex-col gap-0.5">
                            <span>{' '}</span>
                            <div className="text-body-s">
                                <Badge status="neutral" customText={' '} />
                            </div>
                        </div>
                    </div>
                )
            }
            body={badge && <Badge status={badge.status} customText={t(badge.key)} />}
            trailing={
                <div className="flex flex-col items-end">
                    <span className="text-body-m-semibold">{money(row.amountUsd)}</span>
                    {line && (
                        <span className="text-body-s text-foreground-secondary">
                            {line.key === 'expires'
                                ? t('expires', {
                                      part: 'some',
                                      amount: money(line.amountUsd),
                                      day: lastUsableDay(line.at),
                                  })
                                : t(line.key, { amount: money(line.amountUsd) })}
                        </span>
                    )}
                </div>
            }
            onClick={onOpen}
        />
    )
}
