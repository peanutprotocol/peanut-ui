'use client'

import { useState } from 'react'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Card } from '@/components/0_Bruddle/Card'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'
import { friendFacts, friendStatusKey, spendBandKey } from './rewardsView'
import { UnderReviewSheet } from './UnderReviewSheet'
import { useRewardsFormat } from './useRewardsFormat'

interface FriendSheetProps {
    friend: InvitedFriend | null
    /** what is held for review from this friend */
    inReviewUsd: number
    showMoney: boolean
    offerStopped: boolean
    onClose: () => void
}

/** one friend's facts, each once: activity, spend band, next step, what the inviter earned and a review in progress */
export function FriendSheet({ friend, inReviewUsd, showMoney, offerStopped, onClose }: FriendSheetProps) {
    const t = useAppTranslations('referralRewards')
    const { money } = useRewardsFormat()
    const [reviewOpen, setReviewOpen] = useState(false)
    const facts = friendFacts(showMoney, offerStopped)

    return (
        <Drawer
            open={!!friend}
            onOpenChange={(isOpen) => {
                if (isOpen) return
                setReviewOpen(false)
                onClose()
            }}
        >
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
                            {facts.spendBand && (
                                <DataRow label={t('spentLabel')} value={t(spendBandKey(friend.spendBand))} />
                            )}
                            {facts.nextStep && friend.nextStep && (
                                <DataRow
                                    label={t('nextStepLabel')}
                                    value={t('nextStepValue', {
                                        spend: money(friend.nextStep.spendUsd),
                                        reward: money(friend.nextStep.inviterRewardUsd),
                                    })}
                                />
                            )}
                            {facts.earned && <DataRow label={t('earnedLabel')} value={money(friend.earnedUsd)} />}
                        </Card>
                        {friend.inReview && (
                            <ListItem
                                className="w-full"
                                leading={<IconBubble icon="clock" color="yellow" size="s" />}
                                title={t('underReview')}
                                chevron
                                onClick={() => setReviewOpen(true)}
                                data-testid="rewards-friend-under-review"
                            />
                        )}
                    </div>
                )}
                <UnderReviewSheet
                    amountUsd={inReviewUsd}
                    showMoney={showMoney}
                    open={reviewOpen}
                    onClose={() => setReviewOpen(false)}
                />
            </DrawerContent>
        </Drawer>
    )
}
