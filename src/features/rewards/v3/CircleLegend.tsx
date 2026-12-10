'use client'

import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'

interface CircleLegendProps {
    /** the friend whose avatar stands for a faded one */
    sample: InvitedFriend
    /** the circle draws progress rings only while friends have a next step (money on, offer running) */
    showsRing: boolean
}

const ENTRY = 'flex min-w-0 items-start gap-2'
// one 16px box per mark, so the labels of a column start on one line
const SWATCH = 'flex size-4 shrink-0 items-center justify-center'

/**
 * what the marks of Your circle mean, in the graph's card. two equal columns filled top to bottom, so the free
 * space sits between the columns and a long label wraps inside its own cell. each swatch repeats a mark the graph
 * draws with the same tokens: the active dot, a faded avatar, an invitee dot and the ring colour
 */
export function CircleLegend({ sample, showsRing }: CircleLegendProps) {
    const t = useReferralOfferTranslations('referralRewards')
    return (
        <ul
            className="grid grid-flow-col grid-cols-[repeat(2,minmax(0,auto))] grid-rows-2 justify-between gap-x-4 gap-y-2 text-body-xs text-foreground-secondary"
            data-testid="rewards-circle-legend"
        >
            <li className={ENTRY}>
                <span aria-hidden className={SWATCH}>
                    <span className="size-2.5 rounded-full border border-border-default bg-background-icon-bubble-green" />
                </span>
                {t('statusActive')}
            </li>
            <li className={ENTRY}>
                <span aria-hidden className={SWATCH}>
                    <UserAvatar
                        person={personFrom({ username: sample.handle, avatarKey: sample.avatarKey })}
                        className="size-4 opacity-40"
                        decorative
                    />
                </span>
                {t('circleNotActive')}
            </li>
            <li className={ENTRY}>
                <span aria-hidden className={SWATCH}>
                    <span className="size-3 rounded-full border border-border-subtle bg-background-default" />
                </span>
                {t('circleInvitedByFriend')}
            </li>
            {showsRing && (
                <li className={ENTRY}>
                    <span aria-hidden className={SWATCH}>
                        <span className="size-3.5 rounded-full border-2 border-action-primary" />
                    </span>
                    {t('circleProgress')}
                </li>
            )}
        </ul>
    )
}
