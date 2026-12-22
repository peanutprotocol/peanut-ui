'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend, Reward } from '@/services/rewards'
import { FriendProgressAvatar } from './FriendProgressAvatar'
import { friendRewardTotals, friendRingProgress, friendRowDisplay, friendStatusKey } from './rewardsView'

interface InvitedFriendsListProps {
    friends: InvitedFriend[]
    rewards?: Reward[]
    seasonId?: string
    showMoney: boolean
    offerStopped: boolean
    /** each row says only the friend's activity ("Active", "Signed up", "Dormant"), as Your circle's list does */
    statusLine?: boolean
    onSelect: (friend: InvitedFriend) => void
}

/**
 * the people invited rows: one clean line per friend with no pills (spend band, signed up, all steps done,
 * or not eligible while the offer runs; activity once it stops or on ios), with the ring toward the next step;
 * a tap opens FriendSheet
 */
export function InvitedFriendsList({
    friends,
    rewards = [],
    seasonId,
    showMoney,
    offerStopped,
    statusLine,
    onSelect,
}: InvitedFriendsListProps) {
    const t = useReferralOfferTranslations('referralRewards')

    return (
        <ListGroup data-testid="rewards-friends">
            {friends.map((invited) => {
                const totals = friendRewardTotals(invited.id, rewards, seasonId)
                const bodyKey = statusLine
                    ? friendStatusKey(invited.status)
                    : friendRowDisplay(invited, totals, showMoney, offerStopped)
                return (
                    <ListItem
                        key={invited.id}
                        data-testid={`rewards-friend-${invited.handle}`}
                        leading={
                            <FriendProgressAvatar
                                person={personFrom({ username: invited.handle, avatarKey: invited.avatarKey })}
                                progress={friendRingProgress(invited, showMoney, offerStopped)}
                                activeLabel={null}
                            />
                        }
                        title={invited.handle}
                        truncate
                        body={t(bodyKey)}
                        bodyWrap
                        chevron
                        onClick={() => onSelect(invited)}
                    />
                )
            })}
        </ListGroup>
    )
}
