'use client'

import Image from 'next/image'
import { SANTA_HAT } from '@/assets/mascot'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { CONCEPT_ICONS } from '@/components/0_Bruddle/conceptIcons'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { RewardsResponse } from '@/services/rewards'
import { seasonStartDate } from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsSeasonRowProps {
    /** the running season; null, or a stopped offer, shows the next season instead */
    season: RewardsResponse['season']
    offerStopped: boolean
    /** when true, appends "· get $20" on the same single line */
    showsOffer?: boolean
    /** opens the season sheet; without it the row does not navigate (ios: the sheet is all money) */
    onOpen?: () => void
}

/** the row under the balance card: the running season date window (strictly 1 line), or the next season to come */
export function RewardsSeasonRow({ season, offerStopped, showsOffer = false, onOpen }: RewardsSeasonRowProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { compactMoney, calendarDay } = useRewardsFormat()

    if (!season || offerStopped) {
        return (
            <ListItem
                data-testid="rewards-next-season"
                leading={<IconBubble {...CONCEPT_ICONS.rewards} size="s" />}
                title={t('nextSeasonTitle')}
                body={t('nextSeasonBody')}
            />
        )
    }

    const startDay = calendarDay(seasonStartDate(season))
    const endDay = calendarDay(season.endDate)
    const firstRewardUsd = season.steps[0]?.inviterRewardUsd
    const body =
        showsOffer && firstRewardUsd
            ? t('seasonRowBodyWithOffer', { startDay, endDay, reward: compactMoney(firstRewardUsd) })
            : t('seasonRowBody', { startDay, endDay })

    return (
        <ListItem
            data-testid="rewards-season"
            leading={<Image src={SANTA_HAT} alt="" className="size-8 object-contain" />}
            title={t('seasonTitle', { name: season.name })}
            body={body}
            chevron={!!onOpen}
            onClick={onOpen}
        />
    )
}
