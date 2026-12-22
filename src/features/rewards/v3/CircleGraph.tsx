'use client'

import { useMemo } from 'react'
import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { Person } from '@/lib/person/person.types'
import type { InvitedFriend } from '@/services/rewards'
import { twMerge } from '@/utils/tw'
import { FriendProgressAvatar } from './FriendProgressAvatar'
import {
    CIRCLE_CENTRE,
    circleBounds,
    circleLayout,
    friendRingProgress,
    isFriendActive,
    type CircleBounds,
} from './rewardsView'

interface CircleGraphProps {
    friends: InvitedFriend[]
    /** the signed-in user, in the centre; null draws no centre avatar */
    me: Person | null
    showMoney: boolean
    offerStopped: boolean
    /** a tap on a friend opens their sheet */
    onSelect: (friend: InvitedFriend) => void
    /** sizes the square: a fixed height on People invited. Your circle passes `fit` and no size */
    className?: string
    /** the box is only as large as what is drawn, at the scale of a full-width square, and not the whole square */
    fit?: boolean
}

const SQUARE: CircleBounds = { x: 0, y: 0, width: 100, height: 100 }

/**
 * "Your circle" in Konrad's style (TASK-25297): the user in the centre, each friend as their avatar with the
 * progress ring and the active dot (dormant friends faded), and a blank circle per person a friend invited.
 * plain grey lines, no arrows, no names: the friend sheet names a tapped friend. a data graph, not art:
 * the avatars are the DS UserAvatar and the lines join them
 */
export function CircleGraph({ friends, me, showMoney, offerStopped, onSelect, className, fit }: CircleGraphProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const nodes = useMemo(() => circleLayout(friends), [friends])
    const box = fit ? circleBounds(nodes) : SQUARE
    // a point of the 0-100 layout as css offsets of the box
    const at = ({ x, y }: { x: number; y: number }) => ({
        left: `${((x - box.x) / box.width) * 100}%`,
        top: `${((y - box.y) / box.height) * 100}%`,
    })
    return (
        <div
            role="group"
            aria-label={t('circleTitle')}
            className={twMerge('relative mx-auto', fit ? 'shrink-0' : 'aspect-square', className)}
            // a share of the parent's width, so a cropped circle keeps the distances of the full square
            style={fit ? { width: `${box.width}%`, aspectRatio: `${box.width} / ${box.height}` } : undefined}
            data-testid="rewards-circle"
        >
            <svg
                aria-hidden
                viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
                preserveAspectRatio="none"
                className="absolute inset-0 size-full stroke-border-subtle"
            >
                {nodes.map(({ friend, x, y, dots }) => (
                    <g key={friend.id}>
                        <line x1={CIRCLE_CENTRE} y1={CIRCLE_CENTRE} x2={x} y2={y} vectorEffect="non-scaling-stroke" />
                        {dots.map((dot, i) => (
                            <line key={i} x1={x} y1={y} x2={dot.x} y2={dot.y} vectorEffect="non-scaling-stroke" />
                        ))}
                    </g>
                ))}
            </svg>
            {nodes.flatMap(({ friend, dots }) =>
                dots.map((dot, i) => (
                    <span
                        key={`${friend.id}:${i}`}
                        style={at(dot)}
                        className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-border-subtle bg-background-default"
                        data-testid="rewards-circle-invitee"
                    />
                ))
            )}
            {nodes.map(({ friend, x, y }) => (
                <button
                    key={friend.id}
                    type="button"
                    aria-label={friend.handle}
                    onClick={() => onSelect(friend)}
                    style={at({ x, y })}
                    // the white disc keeps the line out of the ring's gap and out of a faded avatar
                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-background-default after:absolute after:-inset-0.5 focus-visible:outline-[3px] focus-visible:outline-action-focus"
                    data-testid={`rewards-circle-friend-${friend.handle}`}
                >
                    <span className={twMerge('flex', friend.status === 'DORMANT' && 'opacity-40')}>
                        <FriendProgressAvatar
                            person={personFrom({ username: friend.handle, avatarKey: friend.avatarKey })}
                            progress={friendRingProgress(friend, showMoney, offerStopped)}
                            activeLabel={isFriendActive(friend) ? t('statusActive') : null}
                        />
                    </span>
                </button>
            ))}
            {me && (
                <span
                    style={at({ x: CIRCLE_CENTRE, y: CIRCLE_CENTRE })}
                    className="absolute flex -translate-x-1/2 -translate-y-1/2 rounded-full bg-background-default p-1"
                >
                    <UserAvatar person={me} size="s" decorative />
                </span>
            )}
        </div>
    )
}
