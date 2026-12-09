'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Section } from '@/components/0_Bruddle/Section'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { PaybackHistoryItem } from './PaybackHistoryItem'
import { RewardHistoryItem } from './RewardHistoryItem'
import type { RewardHistoryRow, RewardsHistoryRow } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsHistorySheetProps {
    rows: RewardsHistoryRow[]
    /** what the user earned before their cutover: the last row, so the rows add up to "Earned so far" */
    earnedBefore: { amountUsd: number; at: string } | null
    open: boolean
    onClose: () => void
    onExplain: (row: RewardHistoryRow, explainer: 'howItWorks' | 'notApproved') => void
}

/** every reward and every payment paid back, in the screen's order: waiting ones first, then the latest */
export function RewardsHistorySheet({ rows, earnedBefore, open, onClose, onExplain }: RewardsHistorySheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money, instant } = useRewardsFormat()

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
                        {/* a record, not money to spend: no status badge and no tap */}
                        {earnedBefore && (
                            <ListItem
                                data-testid="rewards-history-earned-before"
                                title={t('earnedBefore', { day: instant(earnedBefore.at) })}
                                trailing={<span className="text-body-m-semibold">{money(earnedBefore.amountUsd)}</span>}
                            />
                        )}
                    </ListGroup>
                </Section>
            </DrawerContent>
        </Drawer>
    )
}
