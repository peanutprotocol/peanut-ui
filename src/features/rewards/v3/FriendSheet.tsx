'use client'

import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Card } from '@/components/0_Bruddle/Card'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import Badge from '@/components/Global/Badges/Badge'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'
import {
    friendFacts,
    friendRingProgress,
    friendStatusKey,
    rewardBadge,
    spendBandKey,
    type FriendRewardTotals,
} from './rewardsView'
import { FriendProgressAvatar } from './FriendProgressAvatar'
import { useRewardsFormat } from './useRewardsFormat'

interface FriendSheetProps {
    friend: InvitedFriend | null
    /** what this friend brought the inviter, by state */
    totals: FriendRewardTotals | null
    showMoney: boolean
    offerStopped: boolean
    onClose: () => void
}

/** one friend's facts, each once: activity, spend band, what the inviter earned, what still waits and, last, the next step */
export function FriendSheet({ friend, totals, showMoney, offerStopped, onClose }: FriendSheetProps) {
    const t = useAppTranslations('referralRewards')
    const { money } = useRewardsFormat()
    const facts = friendFacts(showMoney, offerStopped)

    return (
        <Drawer open={!!friend} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={friend?.handle ?? ''} className="py-4">
                {friend && (
                    <div className="flex flex-col items-center gap-4" data-testid="rewards-friend-sheet">
                        <FriendProgressAvatar
                            person={personFrom({
                                username: friend.handle,
                                avatarKey: friend.avatarKey,
                            })}
                            size="xl"
                            progress={friendRingProgress(friend, showMoney, offerStopped)}
                            activeLabel={friend.status === 'ACTIVE' ? t('statusActive') : null}
                        />
                        <p className="text-heading-card text-foreground-primary">{friend.handle}</p>
                        <Card className="w-full divide-y divide-dashed divide-border-default px-4 py-0">
                            <DataRow label={t('activityLabel')} value={t(friendStatusKey(friend.status))} />
                            {facts.spendBand && (
                                <DataRow label={t('spentLabel')} value={t(spendBandKey(friend.spendBand))} />
                            )}
                            {friend.invitedCount > 0 && (
                                <DataRow
                                    label={t('invitedLabel')}
                                    value={t('invitedPeople', { count: friend.invitedCount })}
                                />
                            )}
                            {facts.earned && totals && totals.earnedUsd > 0 && (
                                <DataRow label={t('earnedLabel')} value={money(totals.earnedUsd)} />
                            )}
                            {/* a waiting reward is its own row with the badge the history gives it; ios shows no
                                amount, so there the line under the card says a reward is held */}
                            {showMoney && totals && totals.onTheWayUsd > 0 && (
                                <DataRow
                                    label={t('rewardAmount', { amount: money(totals.onTheWayUsd) })}
                                    value={
                                        <Badge
                                            status={rewardBadge('LOCKED').status}
                                            customText={t(rewardBadge('LOCKED').key)}
                                        />
                                    }
                                />
                            )}
                            {friend.inReview && showMoney && totals && totals.inReviewUsd > 0 && (
                                <DataRow
                                    label={t('rewardAmount', { amount: money(totals.inReviewUsd) })}
                                    value={
                                        <Badge
                                            status={rewardBadge('IN_REVIEW').status}
                                            customText={t(rewardBadge('IN_REVIEW').key)}
                                        />
                                    }
                                />
                            )}
                            {/* the next step closes the card: its bar shows how close the friend is, never the spend */}
                            {facts.nextStep && friend.nextStep && (
                                <div className="pb-3" data-testid="rewards-friend-next-step">
                                    <DataRow
                                        label={t('friendNextLabel', { spend: money(friend.nextStep.spendUsd) })}
                                        value={t('stepRewardMore', { reward: money(friend.nextStep.inviterRewardUsd) })}
                                    />
                                    <ProgressBar
                                        value={friend.nextStep.progress * 100}
                                        fillClassName="bg-action-primary"
                                    />
                                </div>
                            )}
                        </Card>
                        {friend.inReview && (
                            <p
                                className="w-full text-body-s text-foreground-secondary"
                                data-testid="rewards-friend-under-review"
                            >
                                {t('underReviewBody')}
                            </p>
                        )}
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    )
}
