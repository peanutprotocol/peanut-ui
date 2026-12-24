'use client'

import type { ReactNode } from 'react'

/**
 * Covers the zone card with a pulse block while the profile is still the one
 * saved on the device: a status read from it ("Under review", "3 of 4 done")
 * may already be out of date. The card stays laid out but hidden and inert, so
 * the skeleton has its exact size and the swap does not jump (l5-f4). The
 * wrapper tree is the same in both states, so the card does not remount.
 */
export function ZoneSkeletonCover({ covered, children }: { covered: boolean; children: ReactNode }) {
    return (
        <div className="relative" aria-busy={covered || undefined}>
            <div
                className={covered ? 'invisible' : undefined}
                aria-hidden={covered || undefined}
                inert={covered || undefined}
                data-testid={covered ? 'home-attention-covered' : undefined}
            >
                {children}
            </div>
            {covered && (
                <div
                    aria-hidden
                    data-testid="home-attention-skeleton"
                    className="absolute inset-0 animate-pulse rounded-sm bg-background-skeleton"
                />
            )}
        </div>
    )
}
