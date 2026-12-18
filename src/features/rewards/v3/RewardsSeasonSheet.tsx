'use client'

import Image from 'next/image'
import { SANTA_HAT } from '@/assets/mascot'
import { BulletList } from '@/components/0_Bruddle/BulletList'
import { Card } from '@/components/0_Bruddle/Card'
import { DataRow } from '@/components/0_Bruddle/DataRow'
import { Section } from '@/components/0_Bruddle/Section'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import {
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_FRIEND_SPEND_USD,
    REFERRAL_V3_REWARD_LIFE_MONTHS,
    REFERRAL_V3_UNLOCK_WAIT_DAYS,
} from '@/constants/referral-v3.consts'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { RewardsSeason } from '@/services/rewards'
import { seasonStartDate } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsSeasonSheetProps {
    season: RewardsSeason
    open: boolean
    onClose: () => void
}

/**
 * the running season: its date window, what each step pays the inviter (every step GET /rewards sends, the
 * first in full and each later one as "+"), and the friend's side. no terms link yet: the season terms do not
 * exist (TASK-25702), and the general terms still describe the old revenue share
 */
export function RewardsSeasonSheet({ season, open, onClose }: RewardsSeasonSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money, compactMoney, calendarDay } = useRewardsFormat()
    const title = t('seasonTitle', { name: season.name })
    const earlierFriendsBullet =
        season.steps.length >= 2
            ? t('seasonEarlierFriends', {
                  firstSpend: compactMoney(season.steps[0].spendUsd),
                  secondSpend: compactMoney(season.steps[1].spendUsd),
              })
            : t('seasonEarlierFriendsSingle', {
                  spend: compactMoney(season.steps[0]?.spendUsd ?? REFERRAL_V3_FRIEND_SPEND_USD),
              })

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div className="flex flex-col gap-4" data-testid="rewards-season-sheet">
                    <div className="flex flex-col items-center gap-1">
                        <Image src={SANTA_HAT} alt="" className="size-12 object-contain" />
                        <TitleBlock
                            align="center"
                            title={title}
                            description={t('seasonSheetBody', {
                                startDay: calendarDay(seasonStartDate(season)),
                                endDay: calendarDay(season.endDate),
                            })}
                        />
                    </div>
                    <Section title={t('seasonStepsTitle')}>
                        <Card className="w-full divide-y divide-dashed divide-border-default px-4 py-0">
                            {season.steps.map((step, i) => (
                                <DataRow
                                    key={step.spendUsd}
                                    label={t('stepSpent', { spend: money(step.spendUsd) })}
                                    value={
                                        i === 0
                                            ? money(step.inviterRewardUsd)
                                            : t('stepRewardMore', { reward: money(step.inviterRewardUsd) })
                                    }
                                />
                            ))}
                        </Card>
                    </Section>
                    <BulletList
                        items={[
                            t('seasonFriendGets', {
                                reward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD),
                                spend: compactMoney(REFERRAL_V3_FRIEND_SPEND_USD),
                            }),
                            t('seasonSpendUntil', { day: calendarDay(season.spendEndDate) }),
                            t('seasonRewardLife', {
                                days: REFERRAL_V3_UNLOCK_WAIT_DAYS,
                                months: REFERRAL_V3_REWARD_LIFE_MONTHS,
                            }),
                            earlierFriendsBullet,
                            t('seasonEligibilityNote'),
                        ]}
                    />
                </div>
            </DrawerContent>
        </Drawer>
    )
}
