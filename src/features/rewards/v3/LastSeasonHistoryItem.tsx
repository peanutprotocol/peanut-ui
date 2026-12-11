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
 * the history's last row, in the same slots as every history row: "Last season" and its one badge on the
 * left, each on one line; the amount earned and what is left on the right, in the width that remains.
 * "$X left" and "expires <day>" share a line joined by " · " when they fit; otherwise the day wraps under
 * the amount and the row grows (Kush, 11 dec 2026)
 */
export function LastSeasonHistoryItem({ row, onOpen, position }: LastSeasonHistoryItemProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money, lastUsableDay } = useRewardsFormat()
    const { badge, line } = row
    const title = <span className="whitespace-nowrap">{t('lastSeason')}</span>

    return (
        <ListItem
            data-testid="rewards-history-earned-last-season"
            position={position}
            // the left column keeps its width and never wraps; the trailing column takes what is left
            className="[&>div:first-child]:shrink-0 [&>div:last-child]:min-w-0 [&>div:last-child]:shrink"
            title={
                badge ? (
                    title
                ) : (
                    // a record with no badge: an invisible copy of the two lines sets the row's height, so every
                    // history row is the same size in every locale, and the title sits centred over it, level
                    // with the amount. the copy mirrors ListItem's title and body lines
                    <div className="grid items-center">
                        <span className="col-start-1 row-start-1">{title}</span>
                        <div aria-hidden className="invisible col-start-1 row-start-1 flex flex-col gap-0.5">
                            <span>{'\u00A0'}</span>
                            <div className="text-body-s">
                                <Badge status="neutral" customText={'\u00A0'} />
                            </div>
                        </div>
                    </div>
                )
            }
            body={
                badge && (
                    <span className="whitespace-nowrap">
                        <Badge status={badge.status} customText={t(badge.key)} />
                    </span>
                )
            }
            trailing={
                <div className="flex min-w-0 flex-col items-end text-right">
                    <span className="text-body-m-semibold">{money(row.amountUsd)}</span>
                    {line?.key === 'left' && (
                        // the dot hangs after the first segment, in a margin the box clips: it shows between the
                        // two segments on one line and is cut off when the day wraps to its own line
                        <span className="max-w-full overflow-hidden text-body-s text-foreground-secondary">
                            <span className="-mr-4 flex flex-wrap justify-end">
                                <span
                                    data-testid="last-season-left"
                                    className="relative mr-4 whitespace-nowrap after:absolute after:left-full after:w-4 after:text-center after:content-['·']"
                                >
                                    {t('amountLeft', { amount: money(line.amountUsd) })}
                                </span>
                                {line.at && (
                                    <span data-testid="last-season-expires" className="mr-4 whitespace-nowrap">
                                        {t('expiresOn', { day: lastUsableDay(line.at) })}
                                    </span>
                                )}
                            </span>
                        </span>
                    )}
                    {line && line.key !== 'left' && (
                        <span className="text-body-s text-foreground-secondary">
                            {t(line.key, { amount: money(line.amountUsd) })}
                        </span>
                    )}
                </div>
            }
            onClick={onOpen}
        />
    )
}
