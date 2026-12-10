'use client'

import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { useShareAction } from '@/components/Global/ShareButton/useShareAction'
import { type CardPosition } from '@/components/Global/Card/card.utils'
import { type IconName } from '@/components/Global/Icons/Icon'

/**
 * A More actions row that shares a link (TASK-25833). Its own component so the
 * share hook mounts only for a receipt that has such a row; `position` comes
 * from the ListGroup around it.
 */
export function ReceiptShareLinkRow({
    icon,
    title,
    url,
    shareTitle,
    onSelect,
    position,
    'data-testid': testId,
}: {
    icon: IconName
    title: string
    url: string
    shareTitle?: string
    /** Runs on the tap, before the share starts. */
    onSelect: () => void
    position?: CardPosition
    'data-testid'?: string
}) {
    const share = useShareAction({ url, title: shareTitle })
    return (
        <ListItem
            title={title}
            leading={<IconBubble icon={icon} color="blue" size="s" />}
            position={position}
            onClick={() => {
                onSelect()
                void share()
            }}
            data-testid={testId}
        />
    )
}
