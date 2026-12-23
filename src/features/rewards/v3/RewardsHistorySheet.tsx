'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { Section } from '@/components/0_Bruddle/Section'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { DateGroup, getDateGroup } from '@/utils/dateGrouping.utils'
import { twMerge } from '@/utils/tw'
import { ExpiredHistoryItem } from './ExpiredHistoryItem'
import { LastSeasonHistoryItem } from './LastSeasonHistoryItem'
import { PaybackHistoryItem } from './PaybackHistoryItem'
import { RewardHistoryItem } from './RewardHistoryItem'
import { isHistoryRowWaiting, type LastSeasonRow, type RewardHistoryRow, type RewardsHistoryRow } from './rewardsView'

interface RewardsHistorySheetProps {
    rows: RewardsHistoryRow[]
    /** what the user earned before their cutover: the last row, so the rows add up to "Earned so far" */
    earnedLastSeason: LastSeasonRow | null
    open: boolean
    onClose: () => void
    onExplain: (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => void
    /** opens the breakdown behind the last season row */
    onOpenLastSeason: () => void
}

/** rewards history: waiting rows grouped at the top, followed by dated transaction groups newest-first */
export function RewardsHistorySheet({
    rows,
    earnedLastSeason,
    open,
    onClose,
    onExplain,
    onOpenLastSeason,
}: RewardsHistorySheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const tHistory = useTranslations('history')
    const format = useFormatter()

    const waitingRows = rows.filter(isHistoryRowWaiting)
    const datedRows = rows.filter((row) => !isHistoryRowWaiting(row))

    const today = new Date()
    const groupHeader = (date: Date, group: DateGroup): string => {
        if (group === DateGroup.Today) return tHistory('today')
        if (group === DateGroup.Yesterday) return tHistory('yesterday')
        return format.dateTime(date, { month: 'long', day: 'numeric', year: 'numeric' })
    }

    const datedGroups: Array<{ key: string; label: string; rows: RewardsHistoryRow[] }> = []
    for (const row of datedRows) {
        const date = new Date(row.at)
        const group = getDateGroup(date, today)
        // key every group by local calendar day so older dates in the same month/year never collapse under one day's label
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
        const last = datedGroups[datedGroups.length - 1]
        if (last && last.key === key) {
            last.rows.push(row)
        } else {
            datedGroups.push({ key, label: groupHeader(date, group), rows: [row] })
        }
    }

    const renderRow = (row: RewardsHistoryRow) => {
        if (row.kind === 'reward') {
            return (
                <RewardHistoryItem
                    key={row.id}
                    row={row}
                    onExplain={onExplain}
                    data-testid={`rewards-history-sheet-row-${row.id}`}
                />
            )
        }
        if (row.kind === 'expired') {
            return <ExpiredHistoryItem key={row.id} row={row} data-testid={`rewards-history-sheet-row-${row.id}`} />
        }
        return <PaybackHistoryItem key={row.id} row={row} data-testid={`rewards-history-sheet-row-${row.id}`} />
    }

    const hasPriorGroups = waitingRows.length > 0 || datedGroups.length > 0

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={t('history')} className="py-4">
                <Section title={t('history')} data-testid="rewards-history-sheet">
                    <div>
                        {waitingRows.length > 0 && (
                            <div data-testid="rewards-history-waiting">
                                <div className="mb-2 text-label-m text-foreground-primary">{t('historyWaiting')}</div>
                                <ListGroup>{waitingRows.map(renderRow)}</ListGroup>
                            </div>
                        )}
                        {datedGroups.map((group, index) => (
                            <div key={group.key}>
                                <div
                                    className={twMerge(
                                        'mb-2 text-label-m text-foreground-primary',
                                        (waitingRows.length > 0 || index > 0) && 'mt-2'
                                    )}
                                >
                                    {group.label}
                                </div>
                                <ListGroup>{group.rows.map(renderRow)}</ListGroup>
                            </div>
                        ))}
                        {earnedLastSeason && (
                            <ListGroup className={hasPriorGroups ? 'mt-4' : undefined}>
                                <LastSeasonHistoryItem row={earnedLastSeason} onOpen={onOpenLastSeason} />
                            </ListGroup>
                        )}
                    </div>
                </Section>
            </DrawerContent>
        </Drawer>
    )
}
