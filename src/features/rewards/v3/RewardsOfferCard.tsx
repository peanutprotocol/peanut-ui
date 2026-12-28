'use client'

import Image from 'next/image'
import { PEANUT_SITTING_SANTA } from '@/assets/mascot'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Icon } from '@/components/Global/Icons/Icon'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import type { Person } from '@/lib/person/person.types'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsOfferCardProps {
    offer: { spend: number; reward: number; inviterReward: number }
    me: Person | null
    sharing: boolean
    onInvite: () => void
}

export function RewardsOfferCard({ offer, me, sharing, onInvite }: RewardsOfferCardProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { compactMoney } = useRewardsFormat()
    const column = (avatar: React.ReactNode, label: string, value: number) => (
        <div className="flex flex-col items-center gap-1">
            {avatar}
            <span className="mt-1 text-body-xs text-foreground-secondary">{label}</span>
            <strong className="text-heading-m">{compactMoney(value)}</strong>
        </div>
    )

    return (
        <Card
            className="relative mt-25 flex flex-col items-center gap-4 px-6 pt-16 pb-6 @max-[15rem]:px-2"
            data-testid="rewards-balance"
        >
            <Image
                src={PEANUT_SITTING_SANTA}
                alt=""
                aria-hidden
                className="absolute -top-25 left-1/2 h-auto w-24 -translate-x-1/2"
            />
            <TitleBlock
                align="center"
                size="s"
                data-testid="rewards-offer"
                title={
                    <span className="block text-balance [overflow-wrap:anywhere]">
                        {t('offerSpendTitle', { spend: compactMoney(offer.spend) })}
                    </span>
                }
            />
            <div className="my-2 grid w-full grid-cols-2 divide-x divide-border-default text-center @max-[15rem]:grid-cols-1 @max-[15rem]:gap-3 @max-[15rem]:divide-x-0">
                {column(me && <UserAvatar person={me} size="s" decorative />, t('youGet'), offer.inviterReward)}
                {column(
                    <span
                        aria-hidden
                        className="flex size-8 items-center justify-center rounded-full border border-dashed border-border-default"
                    >
                        <Icon name="plus" size={16} />
                    </span>,
                    t('friendGets'),
                    offer.reward
                )}
            </div>
            <Button
                variant="primary"
                icon={sharing ? 'share' : undefined}
                className="w-full"
                onClick={onInvite}
                data-testid="rewards-share-invite"
            >
                {sharing ? t('shareInvite') : t('inviteFriends')}
            </Button>
        </Card>
    )
}
