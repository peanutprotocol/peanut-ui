'use client'

import { Card } from '@/components/0_Bruddle/Card'
import PageContainer from '@/components/0_Bruddle/PageContainer'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Skeleton } from '@/components/0_Bruddle/Skeleton'
import { SkeletonList } from '@/components/0_Bruddle/SkeletonList'
import NavHeader from '@/components/Global/NavHeader'
import { SeatedSantaEdge } from '@/features/seasonal/SeatedSantaEdge'
import { useChristmasThemeActive } from '@/features/seasonal/useChristmasThemeActive'
import { twMerge } from '@/utils/tw'

/**
 * Rewards while it loads, laid out as a returning user's screen (RewardsV3Screen): the real header, santa's
 * headroom while the christmas theme runs, the balance card (amount, label, invite button, How it works link),
 * then the Earned so far and season rows, at their loaded sizes.
 */
export function RewardsSkeleton({ title, onPrev }: { title: string; onPrev: () => void }) {
    const christmasActive = useChristmasThemeActive()
    return (
        <PageContainer>
            <PageStack>
                <NavHeader title={title} onPrev={onPrev} />
                <div className="flex flex-col gap-4">
                    <SeatedSantaEdge enabled={christmasActive}>
                        <Card
                            className={twMerge(
                                'flex flex-col items-center gap-4 p-6',
                                // the same room for santa's feet as the loaded card
                                christmasActive && 'pt-16 [@media_screen_and_(max-height:740px)]:pt-10'
                            )}
                        >
                            <div className="flex flex-col items-center gap-1">
                                <Skeleton className="my-1 h-10 w-32" />
                                <Skeleton className="my-1 h-3 w-20" />
                            </div>
                            <Skeleton className="h-11 w-full rounded-full" />
                            {/* the How it works link: a 16px text row */}
                            <Skeleton className="mt-2 h-4 w-24" />
                        </Card>
                    </SeatedSantaEdge>
                    {/* Earned so far, then the season row: two separate rows, 16px apart */}
                    <SkeletonList count={1} trailing chevron />
                    <SkeletonList count={1} body chevron />
                </div>
            </PageStack>
        </PageContainer>
    )
}
