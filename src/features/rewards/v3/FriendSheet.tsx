'use client'

import { Callout } from '@/components/0_Bruddle/Callout'
import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import ProgressBar from '@/components/0_Bruddle/ProgressBar'
import Badge from '@/components/Global/Badges/Badge'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import ShareButton from '@/components/Global/ShareButton'
import { RewardDisplayState } from '@/constants/api-enums.generated'
import {
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_FRIEND_SPEND_USD,
    REFERRAL_V3_SPEND_END_DATE,
} from '@/constants/referral-v3.consts'
import { useAuth } from '@/context/authContext'
import { useRouter } from 'next/navigation'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend, Reward, RewardsSeason } from '@/services/rewards'
import { profileUrl } from '@/utils/native-routes'
import { sharerCountryAllowsOffer } from '@/utils/referral-offer.utils'
import { friendRingProgress, friendSheetModel, isFriendClosed, rewardBadge } from './rewardsView'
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

/**
 * one friend: header row opening the friend's profile, one dashed card of step rows with the same label
 * in every state (badges once earned, progress bar and helper on the active step, total only when all
 * rewards are ready), or the pre-season ineligible callout. eligible <$100 friends get Share $10 offer
 * a friend whose account is closed keeps the card; their header row says so and opens nothing
 */
export function FriendSheet({ friend, rewards, season, showMoney, offerStopped, onClose }: FriendSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const router = useRouter()
    const { compactMoney, calendarDay } = useRewardsFormat()
    const { user } = useAuth()
    // the country check of the other share buttons, without their sign-up window: this friend already signed up
    const maySharePromo = sharerCountryAllowsOffer(user?.residence)
    const model = friend ? friendSheetModel(friend, rewards, season, showMoney, offerStopped, maySharePromo) : null
    const isClosed = !!friend && isFriendClosed(friend)
    const spendEndDay = calendarDay(season?.spendEndDate ?? REFERRAL_V3_SPEND_END_DATE)
    const maxSpendUsd = season?.steps[season.steps.length - 1]?.spendUsd ?? 250

    // one label per step in every state; a later step carries the plus the season sheet uses
    const stepLabel = (spendUsd: number, rewardUsd: number) => {
        const later = (season?.steps.findIndex((step) => step.spendUsd === spendUsd) ?? -1) > 0
        const reward = compactMoney(rewardUsd)
        return t('stepMilestoneForSpent', {
            reward: later ? t('stepRewardMore', { reward }) : reward,
            spend: compactMoney(spendUsd),
        })
    }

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
                                    activeLabel={null}
                                />
                            }
                            title={friend.handle}
                            body={model.headerLineKey ? t(model.headerLineKey) : undefined}
                            bodyWrap
                            truncate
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
                        {model.hasCard && (
                            <Card className="w-full divide-y divide-dashed divide-border-default px-4 py-0">
                                {model.rewardRows.map((row) => {
                                    const showBadge =
                                        row.state === RewardDisplayState.LOCKED ||
                                        row.state === RewardDisplayState.IN_REVIEW ||
                                        row.state === RewardDisplayState.FORFEITED
                                    const badge = showBadge ? rewardBadge(row.state, row.partlySpent) : null
                                    const isUnlocking = row.state === RewardDisplayState.LOCKED
                                    const labelText =
                                        row.stepSpendUsd !== null
                                            ? stepLabel(row.stepSpendUsd, row.amountUsd)
                                            : t('rewardAmount', { amount: compactMoney(row.amountUsd) })
                                    return (
                                        <DataRow
                                            key={row.id}
                                            wrapLabel
                                            label={
                                                <span className="text-label-l text-foreground-primary">
                                                    {labelText}
                                                </span>
                                            }
                                            moreInfoText={isUnlocking ? t('unlockingTooltip') : undefined}
                                            moreInfoTestId={
                                                isUnlocking ? `friend-sheet-unlocking-tooltip-${row.id}` : undefined
                                            }
                                            value={
                                                badge ? <Badge status={badge.status} customText={t(badge.key)} /> : null
                                            }
                                        />
                                    )
                                })}
                                {model.pendingSteps.map((step) => (
                                    <div key={step.spendUsd} data-testid="rewards-friend-presweep">
                                        <DataRow
                                            wrapLabel
                                            label={
                                                <span className="text-label-l text-foreground-primary">
                                                    {stepLabel(step.spendUsd, step.inviterRewardUsd)}
                                                </span>
                                            }
                                            moreInfoText={t('unlockingTooltip')}
                                            moreInfoTestId={`friend-sheet-presweep-tooltip-${step.spendUsd}`}
                                            value={<Badge status="pending" customText={t('stateLocked')} />}
                                        />
                                    </div>
                                ))}
                                {model.nextStep &&
                                    (model.showShareOffer ? (
                                        <div
                                            className="flex flex-col gap-2 py-4"
                                            data-testid="rewards-friend-next-step"
                                        >
                                            <p className="text-label-l text-foreground-primary">
                                                {t('friendFirstTargetTitle', {
                                                    reward: compactMoney(model.nextStep.inviterRewardUsd),
                                                })}
                                            </p>
                                            <p className="text-body-xs text-foreground-secondary">
                                                {t('friendFirstTargetBody', {
                                                    handle: friend.handle,
                                                    friendReward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD),
                                                    spend: compactMoney(model.nextStep.spendUsd),
                                                })}
                                            </p>
                                            <div
                                                className="mt-1"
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
                                        </div>
                                    ) : (
                                        <div className="pb-3" data-testid="rewards-friend-next-step">
                                            <DataRow
                                                wrapLabel
                                                label={
                                                    <span className="text-label-l text-foreground-primary">
                                                        {stepLabel(
                                                            model.nextStep.spendUsd,
                                                            model.nextStep.inviterRewardUsd
                                                        )}
                                                    </span>
                                                }
                                                value={null}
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
                                            <p className="mt-2 text-body-xs text-foreground-secondary">
                                                {t('friendLaterStepHelper')}
                                            </p>
                                        </div>
                                    ))}
                                {model.thenStep && (
                                    <DataRow
                                        wrapLabel
                                        label={
                                            <span className="text-label-l text-foreground-primary">
                                                {stepLabel(model.thenStep.spendUsd, model.thenStep.inviterRewardUsd)}
                                            </span>
                                        }
                                        value={null}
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
                        {model.ineligible === 'PRE_SEASON_PASSED' && (
                            <Callout priority="info" data-testid="rewards-friend-ineligible">
                                {t('ineligiblePreSeason', { maxSpend: compactMoney(maxSpendUsd) })}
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
                                        day: spendEndDay,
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
