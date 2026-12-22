'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'
import { FriendProgressAvatar } from './FriendProgressAvatar'
import {
    friendActivityLine,
    friendRingProgress,
    friendRowLine,
    isFriendActive,
    type FriendRowLine,
} from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface InvitedFriendsListProps {
    friends: InvitedFriend[]
    showMoney: boolean
    offerStopped: boolean
    /** each row says only the friend's activity ("Active", "Signed up", "Dormant", or a closed account), as Your circle's list does */
    statusLine?: boolean
    onSelect: (friend: InvitedFriend) => void
}

/**
 * the people invited rows: each friend's next step while the offer runs (activity once it stops, and on ios),
 * with the ring toward that step and the active dot on the avatar; a tap selects the friend for the friend sheet
 */
export function InvitedFriendsList({
    friends,
    showMoney,
    offerStopped,
    statusLine,
    onSelect,
}: InvitedFriendsListProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { money } = useRewardsFormat()
    return (
        <ListGroup data-testid="rewards-friends">
            {friends.map((invited) => {
                const line: FriendRowLine = statusLine
                    ? friendActivityLine(invited)
                    : friendRowLine(invited, showMoney, offerStopped)
                return (
                    <ListItem
                        key={invited.id}
                        data-testid={`rewards-friend-${invited.handle}`}
                        leading={
                            <FriendProgressAvatar
                                person={personFrom({ username: invited.handle, avatarKey: invited.avatarKey })}
                                progress={friendRingProgress(invited, showMoney, offerStopped)}
                                activeLabel={isFriendActive(invited) ? t('statusActive') : null}
                            />
                        }
                        title={invited.handle}
                        truncate
                        body={
                            line.key === 'friendNext'
                                ? t('friendNext', { spend: money(line.spendUsd), reward: money(line.inviterRewardUsd) })
                                : t(line.key)
                        }
                        chevron
                        onClick={() => onSelect(invited)}
                    />
                )
            })}
        </ListGroup>
    )
}
