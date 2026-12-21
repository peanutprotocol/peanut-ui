'use client'

import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Card } from '@/components/0_Bruddle/Card'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import Badge from '@/components/Global/Badges/Badge'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { useRouter } from 'next/navigation'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'
import { profileUrl } from '@/utils/native-routes'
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

/**
 * one friend: a row with the avatar, the name and the spend band (the activity without money) that opens the friend's
 * profile, then one card with the next step and its bar first, what the inviter earned, and what still waits.
 * a friend whose account is closed keeps the card; their row says so and opens nothing
 */
export function FriendSheet({ friend, totals, showMoney, offerStopped, onClose }: FriendSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const router = useRouter()
    const { money } = useRewardsFormat()
    const facts = friendFacts(showMoney, offerStopped)
    const next = facts.nextStep ? friend?.nextStep : null
    const earnedUsd = facts.earned ? (totals?.earnedUsd ?? 0) : 0
    // a waiting reward shows its amount, so ios (no money) has no row: the line under the card says a reward is held
    const onTheWayUsd = showMoney ? (totals?.onTheWayUsd ?? 0) : 0
    const inReviewUsd = showMoney && friend?.inReview ? (totals?.inReviewUsd ?? 0) : 0
    // ios and a stopped offer can leave nothing to list: then no empty card
    const hasCard = !!next || earnedUsd > 0 || onTheWayUsd > 0 || inReviewUsd > 0
    // an older api sends no field: only an explicit false means the profile no longer opens
    const isClosed = friend?.profileAvailable === false

    return (
        <Drawer open={!!friend} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={friend?.handle ?? ''} className="py-4">
                {friend && (
                    <div className="flex flex-col gap-4" data-testid="rewards-friend-sheet">
                        <ListItem
                            leading={
                                <FriendProgressAvatar
                                    person={personFrom({
                                        username: friend.handle,
                                        avatarKey: friend.avatarKey,
                                    })}
                                    progress={friendRingProgress(friend, showMoney, offerStopped)}
                                    activeLabel={!isClosed && friend.status === 'ACTIVE' ? t('statusActive') : null}
                                />
                            }
                            title={friend.handle}
                            truncate
                            body={
                                isClosed
                                    ? t('friendAccountClosed')
                                    : facts.spendBand
                                      ? t(spendBandKey(friend.spendBand))
                                      : t(friendStatusKey(friend.status))
                            }
                            chevron={!isClosed}
                            // the drawer closes first, so it is not open over the profile or on the way back
                            onClick={
                                isClosed
                                    ? undefined
                                    : () => {
                                          onClose()
                                          router.push(profileUrl(friend.handle))
                                      }
                            }
                            data-testid="rewards-friend-profile"
                        />
                        {hasCard && (
                            <Card className="w-full divide-y divide-dashed divide-border-default px-4 py-0">
                                {/* the next step leads: its bar shows how close the friend is, never the spend */}
                                {next && (
                                    <div className="pb-3" data-testid="rewards-friend-next-step">
                                        <DataRow
                                            label={t('friendNextLabel', { spend: money(next.spendUsd) })}
                                            value={t('stepRewardMore', { reward: money(next.inviterRewardUsd) })}
                                        />
                                        <div
                                            role="progressbar"
                                            aria-label={t('friendNextProgress', {
                                                percent: Math.round(next.progress * 100),
                                            })}
                                            aria-valuenow={Math.round(next.progress * 100)}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                        >
                                            <ProgressBar
                                                value={next.progress * 100}
                                                fillClassName="bg-action-primary"
                                            />
                                        </div>
                                    </div>
                                )}
                                {/* next to the next step, what was earned is a row like it; alone it is a sentence */}
                                {earnedUsd > 0 &&
                                    (next ? (
                                        <DataRow label={t('earnedLabel')} value={money(earnedUsd)} />
                                    ) : (
                                        <p
                                            className="py-3 text-body-s text-foreground-primary"
                                            data-testid="rewards-friend-earned"
                                        >
                                            {t('earnedFromFriend', {
                                                amount: money(earnedUsd),
                                                handle: friend.handle,
                                            })}
                                        </p>
                                    ))}
                                {/* a waiting reward is its own row with the badge the history gives it */}
                                {onTheWayUsd > 0 && (
                                    <DataRow
                                        label={t('rewardAmount', { amount: money(onTheWayUsd) })}
                                        value={
                                            <Badge
                                                status={rewardBadge('LOCKED').status}
                                                customText={t(rewardBadge('LOCKED').key)}
                                            />
                                        }
                                    />
                                )}
                                {inReviewUsd > 0 && (
                                    <DataRow
                                        label={t('rewardAmount', { amount: money(inReviewUsd) })}
                                        value={
                                            <Badge
                                                status={rewardBadge('IN_REVIEW').status}
                                                customText={t(rewardBadge('IN_REVIEW').key)}
                                            />
                                        }
                                    />
                                )}
                            </Card>
                        )}
                        {friend.inReview && (
                            <p
                                className="text-body-s text-foreground-secondary"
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
