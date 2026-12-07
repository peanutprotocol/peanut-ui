'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { Section } from '@/components/0_Bruddle/Section'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { PaybackHistoryItem } from './PaybackHistoryItem'
import { RewardHistoryItem } from './RewardHistoryItem'
import type { RewardHistoryRow, RewardsHistoryRow } from './rewardsView'

interface RewardsHistorySheetProps {
    rows: RewardsHistoryRow[]
    open: boolean
    onClose: () => void
    onExplain: (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => void
}

/** every reward and every payment paid back, in the screen's order: waiting ones first, then the latest */
export function RewardsHistorySheet({ rows, open, onClose, onExplain }: RewardsHistorySheetProps) {
    const t = useAppTranslations('referralRewards')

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
                    </ListGroup>
                </Section>
            </DrawerContent>
        </Drawer>
    )
}
