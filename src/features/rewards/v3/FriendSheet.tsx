'use client'

import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Card } from '@/components/0_Bruddle/Card'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'
import { friendStatusKey, spendBandKey } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface FriendSheetProps {
    friend: InvitedFriend | null
    showMoney: boolean
    onClose: () => void
}

/** One friend's facts, each once: activity, spend band, next step and what the inviter earned. */
export function FriendSheet({ friend, showMoney, onClose }: FriendSheetProps) {
    const t = useAppTranslations('referralRewards')
    const { money } = useRewardsFormat()

    return (
        <Drawer open={!!friend} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={friend?.handle ?? ''} className="py-4">
                {friend && (
                    <div className="flex flex-col items-center gap-4" data-testid="rewards-friend-sheet">
                        <UserAvatar
                            person={personFrom({
                                userId: friend.id,
                                username: friend.handle,
                                avatarKey: friend.avatarKey,
                            })}
                            size="xl"
                            decorative
                        />
                        <p className="text-heading-card text-foreground-primary">{friend.handle}</p>
                        <Card className="w-full divide-y divide-dashed divide-border-default px-4 py-0">
                            <DataRow label={t('activityLabel')} value={t(friendStatusKey(friend.status))} />
                            <DataRow label={t('spentLabel')} value={t(spendBandKey(friend.spendBand))} />
                            {friend.nextStep && (
                                <DataRow
                                    label={t('nextStepLabel')}
                                    value={t('nextStepValue', {
                                        spend: money(friend.nextStep.spendUsd),
                                        reward: money(friend.nextStep.inviterRewardUsd),
                                    })}
                                />
                            )}
                            {showMoney && <DataRow label={t('earnedLabel')} value={money(friend.earnedUsd)} />}
                        </Card>
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    )
}
