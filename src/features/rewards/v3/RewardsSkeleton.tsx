'use client'

import { Card } from '@/components/0_Bruddle/Card'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import NavHeader from '@/components/Global/NavHeader'

/**
 * Rewards while it loads: the real header, then the balance card (amount,
 * label, invite button) and the season row under it, at their loaded sizes.
 */
export function RewardsSkeleton({ title, onPrev }: { title: string; onPrev: () => void }) {
    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={title} onPrev={onPrev} />
                <div className="flex flex-col gap-4">
                    <Card className="flex flex-col items-center gap-4 p-6">
                        <div className="flex flex-col items-center gap-1">
                            <Skeleton className="my-1 h-10 w-32" />
                            <Skeleton className="my-1 h-3 w-20" />
                        </div>
                        <Skeleton className="h-11 w-full rounded-full" />
                    </Card>
                    <SkeletonList count={1} body />
                </div>
            </PageStack>
        </PageContainer>
    )
}
