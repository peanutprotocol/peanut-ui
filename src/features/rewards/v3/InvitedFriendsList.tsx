'use client'

import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import Badge from '@/components/Global/Badges/Badge'
import { useReferralOfferTranslations } from '@/hooks/useReferralOfferTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend, Reward, RewardsSeason } from '@/services/rewards'
import { FriendProgressAvatar } from './FriendProgressAvatar'
import {
    friendRewardTotals,
    friendRingProgress,
    friendRowDisplay,
    friendStatusKey,
    type FriendRowBadge,
    type FriendRowDisplayLine,
} from './rewardsView'
import { useRewardsFormat } from './useRewardsFormat'

interface InvitedFriendsListProps {
    friends: InvitedFriend[]
    rewards?: Reward[]
    seasonId?: string
    seasonSteps?: RewardsSeason['steps']
    showMoney: boolean
    offerStopped: boolean
    /** each row says only the friend's activity ("Active", "Signed up", "Dormant"), as Your circle's list does */
    statusLine?: boolean
    onSelect: (friend: InvitedFriend) => void
}

/**
 * the people invited rows: each friend's plain-english next step and compact status badge while the offer runs
 * (activity once it stops, and on ios), with the ring toward that step; a tap opens FriendSheet
 */
export function InvitedFriendsList({
    friends,
    rewards = [],
    seasonId,
    seasonSteps,
    showMoney,
    offerStopped,
    statusLine,
    onSelect,
}: InvitedFriendsListProps) {
    const t = useReferralOfferTranslations('referralRewards')
    const { compactMoney } = useRewardsFormat()

    const renderBody = (line: FriendRowDisplayLine) => {
        if (line.key === 'friendFirstStep' || line.key === 'friendLaterStep') {
            return t(line.key, {
                spend: compactMoney(line.spendUsd),
                reward: compactMoney(line.inviterRewardUsd),
            })
        }
        return t(line.key)
    }

    const renderBadge = (badge: FriendRowBadge) => {
        const text =
            badge.key === 'friendBadgeUnlocking'
                ? t('friendBadgeUnlocking', { amount: compactMoney(badge.amountUsd) })
                : badge.key === 'earnedAmount'
                  ? compactMoney(badge.amountUsd)
                  : t(badge.key)
        return <Badge status={badge.status} customText={text} />
    }

    return (
        <ListGroup data-testid="rewards-friends">
            {friends.map((invited) => {
                const totals = friendRewardTotals(invited.id, rewards, seasonId)
                const display = statusLine
                    ? { line: { key: friendStatusKey(invited.status) } as FriendRowDisplayLine, badge: null }
                    : friendRowDisplay(invited, totals, showMoney, offerStopped, seasonSteps)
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
                        body={display.line ? renderBody(display.line) : undefined}
                        bodyWrap
                        trailing={display.badge ? renderBadge(display.badge) : undefined}
                        chevron
                        onClick={() => onSelect(invited)}
                    />
                )
            })}
        </ListGroup>
    )
}
