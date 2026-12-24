'use client'

import type { ReactNode } from 'react'
import Card from '@/components/Global/Card'
import { twMerge } from '@/utils/tw'

// ponytail: swap to 0_Bruddle/Skeleton once peanut-ui#4805 merges
const FILL = 'animate-pulse rounded bg-background-skeleton motion-reduce:animate-none'

// more rows than any card is tall: the frame clips the ones that do not fit
const ROWS = [0, 1, 2, 3, 4, 5]

/**
 * Covers the zone card with a skeleton while the profile is still the one
 * saved on the device: a status read from it ("Under review", "3 of 4 done")
 * may already be out of date. The card stays laid out but hidden and inert, so
 * the skeleton has its exact size and the swap does not jump (l5-f4). The
 * wrapper tree is the same in both states, so the card does not remount.
 *
 * The skeleton is the frame of the getting-started checklist, the most common
 * zone card, with its paddings and line boxes (GettingStartedChecklist,
 * ListItem), so it reads like the other skeletons in the app rather than one
 * grey slab (Kush, 2026-12-24).
 */
export function ZoneSkeletonCover({ covered, children }: { covered: boolean; children: ReactNode }) {
    return (
        <div className="relative" aria-busy={covered || undefined}>
            <div
                className={covered ? 'peer invisible' : undefined}
                aria-hidden={covered || undefined}
                inert={covered || undefined}
                data-testid={covered ? 'home-attention-covered' : undefined}
            >
                {children}
            </div>
            {/* nothing to cover while the zone draws no card: the frame
                would show as a bare 2px line (peer-empty) */}
            {covered && (
                <div aria-hidden data-testid="home-attention-skeleton" className="absolute inset-0 peer-empty:hidden">
                    <Card className="h-full overflow-hidden p-0">
                        {/* the progress head: one body-s line, then the 6px bar */}
                        <div className="flex flex-col gap-2 p-4">
                            <span className="flex h-5 items-center">
                                <span className={twMerge(FILL, 'h-3 w-24')} />
                            </span>
                            <span className={twMerge(FILL, 'h-1.5 w-full rounded-full')} />
                        </div>
                        {ROWS.map((row) => (
                            <div key={row} className="flex items-center gap-3 border-t border-border-default p-4">
                                <span className={twMerge(FILL, 'size-8 shrink-0 rounded-full')} />
                                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <span className="flex h-5 items-center">
                                        <span className={twMerge(FILL, 'h-4 w-36 max-w-full')} />
                                    </span>
                                    <span className="flex h-5 items-center">
                                        <span className={twMerge(FILL, 'h-3 w-24 max-w-full')} />
                                    </span>
                                </div>
                                <span className={twMerge(FILL, 'size-5 shrink-0 rounded-full')} />
                            </div>
                        ))}
                    </Card>
                </div>
            )}
        </div>
    )
}
