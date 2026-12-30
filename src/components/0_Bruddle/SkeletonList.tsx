'use client'

import { useTranslations } from 'next-intl'
import { ListItem } from '@/components/0_Bruddle/ListItem'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import { getCardPosition } from '@/components/Global/Card/card.utils'
import { twMerge } from '@/utils/tw'

interface SkeletonListProps {
    /** rows to show: match what the loaded list shows first */
    count?: number
    /** the avatar slot on the left, in px: 0 for rows that show only text, 40 for an avatar with a ring */
    leading?: 0 | 32 | 40
    /** a second line under the title, as transaction rows have */
    body?: boolean
    /** a value on the right, as an amount */
    trailing?: boolean
    chevron?: boolean
}

/**
 * A loading list: real ListItem rows with placeholder slots, so each row has
 * the loaded row's height. Each line placeholder fills its 20px line box.
 * Screen readers hear one "Loading" for the whole list.
 */
export const SkeletonList = ({
    count = 5,
    leading = 32,
    body = false,
    trailing = false,
    chevron = false,
}: SkeletonListProps) => {
    const t = useTranslations('common')
    return (
        <div role="status" className="flex flex-col">
            <span className="sr-only">{t('loading')}</span>
            {Array.from({ length: count }).map((_, index) => (
                <ListItem
                    key={index}
                    position={getCardPosition(index, count)}
                    leading={
                        leading ? (
                            <Skeleton className={twMerge('rounded-full', leading === 40 ? 'size-10' : 'size-8')} />
                        ) : undefined
                    }
                    title={<Skeleton className="my-0.5 h-4 w-32" />}
                    body={body ? <Skeleton className="my-1 h-3 w-20" /> : undefined}
                    trailing={trailing ? <Skeleton className="h-4 w-14" /> : undefined}
                    chevron={chevron}
                />
            ))}
        </div>
    )
}
