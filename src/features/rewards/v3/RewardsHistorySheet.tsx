'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Section } from '@/components/0_Bruddle/Section'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { REFERRAL_V3_FRIEND_SPEND_USD } from '@/constants/referral-v3.consts'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import type { InvitedFriend, Reward } from '@/services/rewards'
import { rewardReasonLabel, rewardStateLabel } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsHistorySheetProps {
    rewards: Reward[]
    friends: InvitedFriend[]
    open: boolean
    onClose: () => void
}

/** every reward with its reason, state and amount; the api sends open rewards first, then history */
export function RewardsHistorySheet({ rewards, friends, open, onClose }: RewardsHistorySheetProps) {
    const t = useAppTranslations('referralRewards')
    const { money, instant } = useRewardsFormat()

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={t('history')} className="py-4">
                <Section title={t('history')} data-testid="rewards-history-sheet">
                    <ListGroup>
                        {rewards.map((reward) => {
                            const reason = rewardReasonLabel(reward, friends)
                            const state = rewardStateLabel(reward)
                            return (
                                <ListItem
                                    key={reward.id}
                                    title={
                                        reason.key === 'reasonInvite'
                                            ? t(reason.key, { handle: reason.handle })
                                            : t(reason.key, { spend: money(REFERRAL_V3_FRIEND_SPEND_USD) })
                                    }
                                    body={'at' in state ? t(state.key, { day: instant(state.at) }) : t(state.key)}
                                    trailing={<span className="text-body-m-semibold">{money(reward.amountUsd)}</span>}
                                />
                            )
                        })}
                    </ListGroup>
                </Section>
            </DrawerContent>
        </Drawer>
    )
}
