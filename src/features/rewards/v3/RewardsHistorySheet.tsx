'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { Section } from '@/components/0_Bruddle/Section'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { RewardHistoryItem } from './RewardHistoryItem'
import type { RewardHistoryRow } from './rewardsView'

interface RewardsHistorySheetProps {
    rows: RewardHistoryRow[]
    open: boolean
    onClose: () => void
    onExplain: (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => void
}

/** every reward, in the screen's order: waiting ones first, then the latest */
export function RewardsHistorySheet({ rows, open, onClose, onExplain }: RewardsHistorySheetProps) {
    const t = useAppTranslations('referralRewards')

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={t('history')} className="py-4">
                <Section title={t('history')} data-testid="rewards-history-sheet">
                    <ListGroup>
                        {rows.map((row) => (
                            <RewardHistoryItem
                                key={row.id}
                                row={row}
                                onExplain={onExplain}
                                data-testid={`rewards-history-sheet-row-${row.id}`}
                            />
                        ))}
                    </ListGroup>
                </Section>
            </DrawerContent>
        </Drawer>
    )
}
