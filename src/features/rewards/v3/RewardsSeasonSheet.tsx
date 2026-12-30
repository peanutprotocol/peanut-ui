'use client'

import Image from 'next/image'
import { SANTA_HAT } from '@/assets/mascot'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { REFERRAL_V3_FRIEND_REWARD_USD, REFERRAL_V3_FRIEND_SPEND_USD } from '@/constants/referral-v3.consts'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { RewardsSeason } from '@/services/rewards'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsSeasonSheetProps {
    season: RewardsSeason
    open: boolean
    onClose: () => void
    onInvite?: () => void
}

export function RewardsSeasonSheet({ season, open, onClose, onInvite }: RewardsSeasonSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { calendarDay, compactMoney } = useRewardsFormat()
    const title = t('seasonTitle', { name: season.name })
    const b = (children: React.ReactNode) => <b>{children}</b>

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div className="flex flex-col gap-4" data-testid="rewards-season-sheet">
                    <div className="flex flex-col items-center gap-1">
                        <Image src={SANTA_HAT} alt="" className="size-12 object-contain" />
                        <TitleBlock align="center" title={title} />
                    </div>
                    <Card className="w-full divide-y divide-border-disabled overflow-hidden">
                        <div className="bg-background-page px-3 py-2">
                            <h3 className="text-label-m">{t('seasonStepsTitle')}</h3>
                            <p className="text-body-xs text-foreground-secondary">
                                {t('spendRule', { day: calendarDay(season.spendEndDate) })}
                            </p>
                        </div>
                        {season.steps.map((step, index) => {
                            const reward = compactMoney(step.inviterRewardUsd)
                            return (
                                <div
                                    key={step.spendUsd}
                                    className="flex flex-wrap items-baseline gap-2 px-3 py-3 text-body-s min-[360px]:text-body-m"
                                >
                                    <b className="min-w-20 text-body-m-semibold">{compactMoney(step.spendUsd)}</b>
                                    <span className="min-w-0 flex-[1_1_9rem] text-pretty [overflow-wrap:anywhere]">
                                        {index === 0 && step.spendUsd === REFERRAL_V3_FRIEND_SPEND_USD
                                            ? t.rich('seasonFirstStep', {
                                                  friendReward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD),
                                                  reward,
                                                  b,
                                              })
                                            : t.rich(index === 0 ? 'seasonBase' : 'seasonMore', { reward, b })}
                                    </span>
                                </div>
                            )
                        })}
                    </Card>
                    {onInvite && (
                        <Button variant="primary" className="w-full" onClick={onInvite}>
                            {t('inviteFriends')}
                        </Button>
                    )}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
