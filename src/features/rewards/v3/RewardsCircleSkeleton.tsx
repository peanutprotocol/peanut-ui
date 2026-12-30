'use client'

import { Card } from '@/components/0_Bruddle/Card'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import NavHeader from '@/components/Global/NavHeader'
import { REWARDS_NAV_TITLE_CLASSES } from './RewardsInfoButton'

/**
 * Your circle while it loads, laid out as the loaded screen (RewardsCircleScreen): the circle card, then the one
 * friends row. the circle's real size depends on the friends, so a square stands in for it.
 */
export function RewardsCircleSkeleton({ title, onPrev }: { title: string; onPrev: () => void }) {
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
                    <Card className="gap-4 p-4">
                        <div className="py-6">
                            <Skeleton className="mx-auto aspect-square w-5/6 rounded-full" />
                        </div>
                    </Card>
                    {/* the friends row shows text only, no avatar */}
                    <SkeletonList count={1} leading={0} trailing chevron />
                </div>
            </PageStack>
        </PageContainer>
    )
}
