'use client'

import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { LastSeasonRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface LastSeasonSheetProps {
    /** null keeps the sheet closed */
    row: LastSeasonRow | null
    onClose: () => void
}

/**
 * the breakdown behind the "Last season" row: where what was earned went. a zero row is hidden, except
 * what is left. one last day when what is left expires together, else one per day with its amount
 */
export function LastSeasonSheet({ row, onClose }: LastSeasonSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money, lastUsableDay } = useRewardsFormat()
    const title = t('earnedLastSeason')

    return (
        <Drawer open={row !== null} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={title} className="py-4">
                {row && (
                    <div className="flex flex-col gap-4" data-testid="rewards-last-season-sheet">
                        <TitleBlock title={title} />
                        <Card className="w-full divide-y divide-dashed divide-border-default px-4 py-0">
                            {row.breakdown.paidOutBeforeUsd > 0 && (
                                <DataRow
                                    label={t('lastSeasonPaidOutBefore')}
                                    value={money(row.breakdown.paidOutBeforeUsd)}
                                    wrapLabel
                                />
                            )}
                            {row.breakdown.spentUsd > 0 && (
                                <DataRow
                                    label={t('lastSeasonSpentSince')}
                                    value={money(row.breakdown.spentUsd)}
                                    wrapLabel
                                />
                            )}
                            {row.breakdown.expiredUsd > 0 && (
                                <DataRow label={t('stateExpired')} value={money(row.breakdown.expiredUsd)} wrapLabel />
                            )}
                            <DataRow label={t('lastSeasonLeft')} value={money(row.breakdown.leftUsd)} wrapLabel />
                            {row.breakdown.lastDays.length === 1 ? (
                                <DataRow
                                    label={t('lastSeasonLastDay')}
                                    value={lastUsableDay(row.breakdown.lastDays[0].at)}
                                    wrapLabel
                                />
                            ) : (
                                row.breakdown.lastDays.map((part) => (
                                    <DataRow
                                        key={part.at}
                                        label={money(part.amountUsd)}
                                        value={t('lastSeasonLastDayOn', { day: lastUsableDay(part.at) })}
                                    />
                                ))
                            )}
                        </Card>
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    )
}
