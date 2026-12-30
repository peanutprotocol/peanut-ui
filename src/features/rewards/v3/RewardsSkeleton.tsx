'use client'

import { Card } from '@/components/0_Bruddle/Card'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import NavHeader from '@/components/Global/NavHeader'
import { REWARDS_NAV_TITLE_CLASSES } from './RewardsInfoButton'

/**
 * Rewards while it loads, laid out as a returning user's screen (RewardsV3Screen): the real header, the balance
 * card (amount, label, expiry line, invite button), then the Earned so far and season rows, at their loaded sizes.
 */
export function RewardsSkeleton({ title, onPrev }: { title: string; onPrev: () => void }) {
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
                <div className="flex flex-col gap-4">
                    <Card className="flex flex-col items-center gap-4 p-6 text-center @max-[15rem]:px-2">
                        <div className="flex flex-col items-center gap-1">
                            <Skeleton className="my-1 h-10 w-32" />
                            <Skeleton className="my-1 h-3 w-20" />
                            {/* the expiry line */}
                            <Skeleton className="my-1 h-3 w-28" />
                        </div>
                        <Skeleton className="h-11 w-full rounded-full" />
                    </Card>
                    {/* Earned so far, then the running season's one-line row: two separate rows, 16px apart */}
                    <SkeletonList count={1} trailing chevron />
                    <SkeletonList count={1} chevron />
                </div>
            </PageStack>
        </PageContainer>
    )
}
