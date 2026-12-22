'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend, Reward } from '@/services/rewards'
import { FriendProgressAvatar } from './FriendProgressAvatar'
import {
    friendRewardTotals,
    friendRingProgress,
    friendRowDisplay,
    friendStatusKey,
    isFriendClosed,
} from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface InvitedFriendsListProps {
    friends: InvitedFriend[]
    rewards?: Reward[]
    seasonId?: string
    showMoney: boolean
    offerStopped: boolean
    /** each row says only the friend's activity ("Active", "Signed up", "Dormant", or a closed account), as Your circle's list does */
    statusLine?: boolean
    onSelect: (friend: InvitedFriend) => void
}

/**
 * the people invited rows: one clean subtitle per friend with no pills (leading with waiting or earned reward
 * amounts while the offer runs, falling back to spend band / signed up / not eligible, and to activity once it
 * stops or on ios), with the ring toward the next step; a tap opens FriendSheet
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
    const { compactMoney } = useRewardsFormat()

    return (
        <ListGroup data-testid="rewards-friends">
            {friends.map((invited) => {
                let body: string
                if (statusLine) {
                    body = t(isFriendClosed(invited) ? 'friendAccountClosed' : friendStatusKey(invited.status))
                } else {
                    const totals = friendRewardTotals(invited.id, rewards, seasonId)
                    const display = friendRowDisplay(invited, totals, showMoney, offerStopped)
                    if (
                        display.key === 'friendAmountUnderReview' ||
                        display.key === 'friendAmountOnTheWay' ||
                        display.key === 'friendAmountEarned'
                    ) {
                        body = t(display.key, { amount: compactMoney(display.amountUsd) })
                    } else if (display.key === 'friendTargetReached') {
                        body = t(display.key, { spend: compactMoney(display.spendUsd) })
                    } else {
                        body = t(display.key)
                    }
                }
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
                        body={body}
                        bodyWrap
                        chevron
                        onClick={() => onSelect(invited)}
                    />
                )
            })}
        </ListGroup>
    )
}
