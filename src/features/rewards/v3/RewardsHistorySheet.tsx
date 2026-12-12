'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { Section } from '@/components/0_Bruddle/Section'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { LastSeasonHistoryItem } from './LastSeasonHistoryItem'
import { PaybackHistoryItem } from './PaybackHistoryItem'
import { RewardHistoryItem } from './RewardHistoryItem'
import type { LastSeasonRow, RewardHistoryRow, RewardsHistoryRow } from './rewardsView'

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

/** every reward and every payment paid back, in the screen's order: waiting ones first, then the latest */
export function RewardsHistorySheet({
    rows,
    earnedLastSeason,
    open,
    onClose,
    onExplain,
    onOpenLastSeason,
}: RewardsHistorySheetProps) {
    const t = useReferralOfferTranslations('referralRewards')

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={t('history')} className="py-4">
                <Section title={t('history')} data-testid="rewards-history-sheet">
                    <ListGroup>
                        {rows.map((row) =>
                            row.kind === 'reward' ? (
                                <RewardHistoryItem
                                    key={row.id}
                                    row={row}
                                    onExplain={onExplain}
                                    data-testid={`rewards-history-sheet-row-${row.id}`}
                                />
                            ) : (
                                <PaybackHistoryItem
                                    key={row.id}
                                    row={row}
                                    data-testid={`rewards-history-sheet-row-${row.id}`}
                                />
                            )
                        )}
                        {earnedLastSeason && <LastSeasonHistoryItem row={earnedLastSeason} onOpen={onOpenLastSeason} />}
                    </ListGroup>
                </Section>
            </DrawerContent>
        </Drawer>
    )
}
