'use client'

import { UserAvatar } from '@/components/Avatar/UserAvatar'
import { ListGroup } from '@/components/0_Bruddle/ListGroup'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { personFrom } from '@/lib/person/person'
import type { InvitedFriend } from '@/services/rewards'
import { friendStatusKey } from './rewardsView'

/** the people invited rows, each by activity only; a tap selects the friend for the friend sheet */
export function InvitedFriendsList({
    friends,
    onSelect,
}: {
    friends: InvitedFriend[]
    onSelect: (friend: InvitedFriend) => void
}) {
    const t = useAppTranslations('referralRewards')
    return (
        <ListGroup data-testid="rewards-friends">
            {friends.map((invited) => (
                <ListItem
                    key={invited.id}
                    data-testid={`rewards-friend-${invited.handle}`}
                    leading={
                        <UserAvatar
                            person={personFrom({ username: invited.handle, avatarKey: invited.avatarKey })}
                            size="s"
                            decorative
                        />
                    }
                    title={invited.handle}
                    truncate
                    body={t(friendStatusKey(invited.status))}
                    chevron
                    onClick={() => onSelect(invited)}
                />
            ))}
        </ListGroup>
    )
}
