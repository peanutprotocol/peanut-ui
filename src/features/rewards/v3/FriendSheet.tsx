'use client'

import { Callout, type CalloutPriority } from '@/components/0_Bruddle/Callout'
import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import Badge from '@/components/Global/Badges/Badge'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import ShareButton from '@/components/Global/ShareButton'
import {
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_FRIEND_SPEND_USD,
    REFERRAL_V3_SIGNUP_BEFORE,
} from '@/constants/referral-v3.consts'
import { useRouter } from 'next/navigation'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend, Reward, RewardsSeason } from '@/services/rewards'
import { profileUrl } from '@/utils/native-routes'
import {
    friendFacts,
    friendRingProgress,
    friendSheetModel,
    friendSheetSubtitleKey,
    rewardBadge,
    unlockTiming,
    type FriendSheetModel,
} from './rewardsView'
import { FriendProgressAvatar } from './FriendProgressAvatar'
import { useRewardsFormat } from './useRewardsFormat'

interface FriendSheetProps {
    friend: InvitedFriend | null
    rewards: Reward[]
    season: RewardsSeason | null
    showMoney: boolean
    offerStopped: boolean
    onClose: () => void
}

const INELIGIBLE_PRIORITY: Record<NonNullable<FriendSheetModel['ineligible']>, CalloutPriority> = {
    PRE_SEASON_PASSED: 'info',
    UNSUPPORTED_REGION: 'error',
    PAID_FRIEND_LIMIT: 'success',
    SPEND_WINDOW_CLOSED: 'attention',
    NOT_ELIGIBLE: 'error',
}

/**
 * one friend: a row with avatar, name and clear activity/spend subtitle opening the friend's profile,
 * then either milestone rows (earned/locked/pre-sweep/pending + next step + then step), or a semantic
 * callout explaining why the friend is not eligible for rewards this season. eligible <$100 friends also
 * get a 1-tap Share $10 offer button
 */
export function FriendSheet({ friend, rewards, season, showMoney, offerStopped, onClose }: FriendSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const router = useRouter()
    const { compactMoney, calendarDay } = useRewardsFormat()
    const facts = friendFacts(showMoney, offerStopped)
    const model = friend ? friendSheetModel(friend, rewards, season, showMoney, offerStopped) : null
    const nowMs = Date.now()

    const renderUnlockSentence = (unlocksAt: string | null) => {
        const timing = unlockTiming(unlocksAt, nowMs)
        if (timing.kind === 'tomorrow') return t('unlocksTomorrowPeriod')
        if (timing.kind === 'day') return t('unlocksOnDayPeriod', { day: calendarDay(timing.at) })
        return t('unlocksSoonPeriod')
    }

    const renderIneligibleText = (reason: NonNullable<FriendSheetModel['ineligible']>) => {
        if (reason === 'PRE_SEASON_PASSED') {
            const maxSpendUsd = season?.steps[season.steps.length - 1]?.spendUsd ?? 250
            return t('ineligiblePreSeason', { maxSpend: compactMoney(maxSpendUsd) })
        }
        if (reason === 'UNSUPPORTED_REGION') return t('ineligibleRegion')
        if (reason === 'PAID_FRIEND_LIMIT') {
            return t('ineligiblePaidLimit', { friendReward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD) })
        }
        if (reason === 'SPEND_WINDOW_CLOSED' && season?.spendEndDate) {
            return t('ineligibleWindowClosed', { day: calendarDay(season.spendEndDate) })
        }
        return t('ineligibleOther')
    }

    const shareEndDay = calendarDay(season?.spendEndDate ?? REFERRAL_V3_SIGNUP_BEFORE)

    return (
        <Drawer open={!!friend} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={friend?.handle ?? ''} className="py-4">
                {friend && model && (
                    <div className="flex flex-col gap-4" data-testid="rewards-friend-sheet">
                        <ListItem
                            leading={
                                <FriendProgressAvatar
                                    person={personFrom({
                                        username: friend.handle,
                                        avatarKey: friend.avatarKey,
                                    })}
                                    progress={friendRingProgress(friend, showMoney, offerStopped)}
                                    activeLabel={friend.status === 'ACTIVE' ? t('statusActive') : null}
                                />
                            }
                            title={friend.handle}
                            truncate
                            body={t(friendSheetSubtitleKey(friend, facts.spendBand))}
                            chevron
                            // the drawer closes first, so it is not open over the profile or on the way back
                            onClick={() => {
                                onClose()
                                router.push(profileUrl(friend.handle))
                            }}
                            data-testid="rewards-friend-profile"
                        />
                        {model.hasCard && (
                            <Card className="w-full divide-y divide-dashed divide-border-default px-4 py-0">
                                {model.rewardRows.map((row) => {
                                    const badge = rewardBadge(row.state, row.partlySpent)
                                    const labelText =
                                        row.stepSpendUsd !== null
                                            ? t('stepMilestoneForSpent', {
                                                  reward: compactMoney(row.amountUsd),
                                                  spend: compactMoney(row.stepSpendUsd),
                                              })
                                            : t('rewardAmount', { amount: compactMoney(row.amountUsd) })
                                    return (
                                        <div key={row.id} className={row.unlocksAt ? 'pb-3' : undefined}>
                                            <DataRow
                                                wrapLabel
                                                label={
                                                    <span className="text-label-l text-foreground-primary">
                                                        {labelText}
                                                    </span>
                                                }
                                                value={<Badge status={badge.status} customText={t(badge.key)} />}
                                            />
                                            {row.unlocksAt && (
                                                <p className="text-body-xs text-foreground-secondary">
                                                    {renderUnlockSentence(row.unlocksAt)}
                                                </p>
                                            )}
                                        </div>
                                    )
                                })}
                                {model.preSweepStep && (
                                    <div className="pb-3" data-testid="rewards-friend-presweep">
                                        <DataRow
                                            wrapLabel
                                            label={
                                                <span className="text-label-l text-foreground-primary">
                                                    {t('stepMilestoneForSpent', {
                                                        reward: compactMoney(model.preSweepStep.inviterRewardUsd),
                                                        spend: compactMoney(model.preSweepStep.spendUsd),
                                                    })}
                                                </span>
                                            }
                                            value={<Badge status="neutral" customText={t('stateLocked')} />}
                                        />
                                        <p className="text-body-xs text-foreground-secondary">
                                            {t('unlocksIn1To2Days')}
                                        </p>
                                    </div>
                                )}
                                {model.nextStep && (
                                    <div className="pb-3" data-testid="rewards-friend-next-step">
                                        <DataRow
                                            label={t('friendNextLabel', {
                                                spend: compactMoney(model.nextStep.spendUsd),
                                            })}
                                            value={t('stepRewardMore', {
                                                reward: compactMoney(model.nextStep.inviterRewardUsd),
                                            })}
                                        />
                                        <div
                                            role="progressbar"
                                            aria-label={t('friendNextProgress', {
                                                percent: Math.round(model.nextStep.progress * 100),
                                            })}
                                            aria-valuenow={Math.round(model.nextStep.progress * 100)}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                        >
                                            <ProgressBar
                                                value={model.nextStep.progress * 100}
                                                fillClassName="bg-action-primary"
                                            />
                                        </div>
                                        {model.nextStep.progress === 0 && model.showShareOffer && (
                                            <p className="mt-2 text-body-xs text-foreground-secondary">
                                                {t('friendFirstStepHelper', {
                                                    friendReward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD),
                                                })}
                                            </p>
                                        )}
                                    </div>
                                )}
                                {model.thenStep && (
                                    <DataRow
                                        label={t('friendThenLabel', { spend: compactMoney(model.thenStep.spendUsd) })}
                                        value={t('stepRewardMore', {
                                            reward: compactMoney(model.thenStep.inviterRewardUsd),
                                        })}
                                    />
                                )}
                                {model.earnedSummaryUsd > 0 && (
                                    <div data-testid="rewards-friend-earned">
                                        <DataRow
                                            label={t('earnedThisSeasonLabel')}
                                            value={compactMoney(model.earnedSummaryUsd)}
                                        />
                                    </div>
                                )}
                            </Card>
                        )}
                        {model.ineligible && (
                            <Callout
                                priority={INELIGIBLE_PRIORITY[model.ineligible]}
                                data-testid="rewards-friend-ineligible"
                            >
                                {renderIneligibleText(model.ineligible)}
                            </Callout>
                        )}
                        {model.showUnderReviewCallout && (
                            <Callout priority="info" data-testid="rewards-friend-under-review">
                                {t('underReviewBody')}
                            </Callout>
                        )}
                        {model.showShareOffer && (
                            <ShareButton
                                className="w-full"
                                generateText={async () =>
                                    t('shareFriendOfferText', {
                                        reward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD),
                                        spend: compactMoney(REFERRAL_V3_FRIEND_SPEND_USD),
                                        day: shareEndDay,
                                    })
                                }
                            >
                                {t('shareFriendOfferCta', {
                                    reward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD),
                                })}
                            </ShareButton>
                        )}
                    </div>
                )}
            </DrawerContent>
        </Drawer>
    )
}
