'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Drawer, DrawerContent } from '@/components/Global/Drawer'
import { Icon, type IconName } from '@/components/Global/Icons/Icon'
import {
    REFERRAL_V3_FRIEND_REWARD_USD,
    REFERRAL_V3_REWARD_LIFE_MONTHS,
    REFERRAL_V3_UNLOCK_WAIT_DAYS,
} from '@/constants/referral-v3.consts'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { RewardsSeason } from '@/services/rewards'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsHowItWorksSheetProps {
    open: boolean
    onClose: () => void
    season: RewardsSeason | null
    onShowTargets?: () => void
}

function detail(icon: IconName, title: string, body: React.ReactNode) {
    return (
        <div className="flex items-start gap-3">
            <Icon name={icon} size={20} className="mt-0.5 shrink-0" />
            <div>
                <h3 className="text-body-m-semibold">{title}</h3>
                <p className="mt-1 text-body-s text-foreground-secondary">{body}</p>
            </div>
        </div>
    )
}

export function RewardsHowItWorksSheet({ open, onClose, season, onShowTargets }: RewardsHowItWorksSheetProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const common = useTranslations('common')
    const { calendarDay, compactMoney } = useRewardsFormat()
    const title = onShowTargets ? t('inviteHowTitle') : t('howTitle')
    const first = season?.steps[0]

    return (
        <Drawer open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
            <DrawerContent accessibleTitle={title} className="py-4">
                <div className="flex flex-col gap-4" data-testid="rewards-how-it-works">
                    <TitleBlock title={title} />
                    {onShowTargets && first
                        ? detail(
                              'users',
                              t('offerSpendTitle', { spend: compactMoney(first.spendUsd) }),
                              t.rich('seasonFirstStep', {
                                  friendReward: compactMoney(REFERRAL_V3_FRIEND_REWARD_USD),
                                  reward: compactMoney(first.inviterRewardUsd),
                                  b: (children) => <b>{children}</b>,
                              })
                          )
                        : detail('wallet', t('howStep4Title'), t('howStep4Body'))}
                    {detail('credit-card', t('howStep1Title'), t('howStep1Body'))}
                    {season &&
                        detail(
                            'gift',
                            t('seasonTitle', { name: season.name }),
                            <>
                                {t('seasonSheetBody', { day: calendarDay(season.endDate) })}{' '}
                                {t('seasonSpendUntil', { day: calendarDay(season.spendEndDate) })}{' '}
                                {t('seasonEligibility')}
                            </>
                        )}
                    {onShowTargets &&
                        season &&
                        season.steps.length > 1 &&
                        detail('gift', t('inviteNextTitle'), t('inviteNextBody'))}
                    {detail(
                        'clock',
                        t('howStep2Title'),
                        t('howStep2Body', { days: REFERRAL_V3_UNLOCK_WAIT_DAYS, status: t('statePending') })
                    )}
                    {detail(
                        'history',
                        t('howStep3Title'),
                        t('howStep3Body', { months: REFERRAL_V3_REWARD_LIFE_MONTHS })
                    )}
                    <Button variant="primary" className="w-full" onClick={onShowTargets ?? onClose}>
                        {onShowTargets ? t('seeTargets') : common('gotIt')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
