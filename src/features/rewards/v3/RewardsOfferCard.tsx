'use client'

import Image from 'next/image'
import { PEANUT_SITTING, SANTA_HAT } from '@/assets/mascot'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { Button } from '@/components/0_Bruddle/Button'
import { Card } from '@/components/0_Bruddle/Card'
import { TitleBlock } from '@/components/0_Bruddle/TitleBlock'
import { Icon } from '@/components/Global/Icons/Icon'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import type { Person } from '@/lib/person/person.types'
import { personFrom } from '@/lib/person/person'
import { useRewardsFormat } from './useRewardsFormat'

interface RewardsOfferCardProps {
    /** the friend's reward and the inviter's first step */
    offer: { reward: number; inviterReward: number }
    seasonName: string
    /** who invited this user (GET /users/me invitedBy); null for a user who signed up alone */
    inviter: string | null
    me: Person | null
    onInvite: () => void
}

/**
 * the balance card of a user with nothing earned and nobody invited, where the offer runs: the sitting
 * mascot in the santa hat on the card's top edge, "Better with friends" and the offer. an invited user also
 * sees the chain from their inviter, through them, to the friend they could invite
 */
export function RewardsOfferCard({ offer, seasonName, inviter, me, onInvite }: RewardsOfferCardProps) {
    const t = useAppTranslations('referralRewards')
    const { money } = useRewardsFormat()
    const amounts = { reward: money(offer.reward), inviterReward: money(offer.inviterReward) }
    const link = <span aria-hidden className="mt-4 w-5 shrink-0 border-t border-border-default" />
    const slot = (avatar: React.ReactNode, label: string) => (
        <span className="flex w-16 flex-col items-center gap-1">
            {avatar}
            <span className="text-body-xs text-foreground-secondary">{label}</span>
        </span>
    )

    return (
        <Card className="relative mt-20 flex flex-col items-center gap-4 px-6 pt-16 pb-6" data-testid="rewards-balance">
            {/* the mascot seats on the card's top edge (design.md assets: PEANUT_SITTING never floats) */}
            <span aria-hidden className="absolute -top-20 left-1/2 w-27 -translate-x-1/2">
                <Image src={PEANUT_SITTING} alt="" className="h-auto w-27" />
                <Image src={SANTA_HAT} alt="" className="absolute -top-3.5 left-11 size-10 rotate-12" />
            </span>
            <TitleBlock
                align="center"
                size="s"
                data-testid="rewards-offer"
                title={t('emptyTitle')}
                description={
                    inviter
                        ? t('emptyInvitedOffer', { inviter, season: seasonName, ...amounts })
                        : t('emptyOffer', { season: seasonName, ...amounts })
                }
            />
            {inviter && (
                <div className="flex items-start justify-center gap-2" data-testid="rewards-invite-chain">
                    {slot(<UserAvatar person={personFrom({ username: inviter })} size="s" decorative />, inviter)}
                    {link}
                    {slot(me && <UserAvatar person={me} size="s" decorative />, t('chainYou'))}
                    {link}
                    {slot(
                        <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-border-default">
                            <Icon name="plus" size={16} />
                        </span>,
                        t('chainYourFriend')
                    )}
                </div>
            )}
            <Button variant="primary" className="w-full" onClick={onInvite}>
                {t('inviteFriends')}
            </Button>
        </Card>
    )
}
