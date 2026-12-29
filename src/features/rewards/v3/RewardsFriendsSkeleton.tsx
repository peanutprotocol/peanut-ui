'use client'

import { Card } from '@/components/0_Bruddle/Card'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import NavHeader from '@/components/Global/NavHeader'
import { REWARDS_NAV_TITLE_CLASSES } from './RewardsInfoButton'

/**
 * People invited while it loads, laid out as the loaded screen with friends (RewardsFriendsScreen): the earned card
 * when money shows, the circle card, the All friends list, then the invite button's place, at their loaded sizes.
 */
export function RewardsFriendsSkeleton({
    title,
    showMoney,
    onPrev,
}: {
    title: string
    showMoney: boolean
    onPrev: () => void
}) {
    return (
        <PageContainer>
            <PageStack className="@container">
                <NavHeader
                    titleClassName={REWARDS_NAV_TITLE_CLASSES}
                    title={title}
                    onPrev={onPrev}
                    // the info button's nav circle, so the title does not shift when it lands
                    rightElement={<Skeleton className="size-10 rounded-full" />}
                />
                <div className="flex flex-col gap-6">
                    {showMoney && (
                        <Card className="items-center gap-1 p-6 text-center @max-[15rem]:px-2">
                            <Skeleton className="my-1 h-10 w-32" />
                            <Skeleton className="my-1 h-3 w-20" />
                        </Card>
                    )}
                    <Card className="py-4">
                        {/* the circle graph is a 256px square */}
                        <Skeleton className="mx-auto aspect-square h-64 rounded-full" />
                    </Card>
                    {/* the All friends section: its title, then the rows */}
                    <div className="flex flex-col gap-2">
                        <Skeleton className="my-0.5 h-5 w-32" />
                        {/* friend avatars carry a progress ring: 40px */}
                        <SkeletonList count={3} leading={40} body chevron />
                    </div>
                </div>
                {/* grey, not live: with no friends the loaded button sits at the top, so a live one here would jump */}
                <Skeleton className="h-11 w-full rounded-full" />
            </PageStack>
        </PageContainer>
    )
}
