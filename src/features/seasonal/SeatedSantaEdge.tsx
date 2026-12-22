'use client'

import Image from 'next/image'
import type { ReactNode } from 'react'
import { PEANUT_SITTING_SANTA } from '@/assets/mascot'
import { twMerge } from '@/utils/tw'
import { useChristmasThemeActive } from './useChristmasThemeActive'

interface SeatedSantaEdgeProps {
    // defaults to the christmas theme window; pass false to disable on a surface
    enabled?: boolean
    className?: string
    children: ReactNode
}

// seats the sitting santa mascot on a standalone hero card's top edge.
// uses on-scale spacing (mt-16 + pt-12 = 112px) above the card so the 100px overhang
// keeps 36-44px of breathing room below headers, and collapses cleanly in print.
// on short screens (max-height 740px, e.g. iphone se) santa shrinks to w-16 (64px overhang)
// and the headroom to mt-10 + pt-6 = 64px, so the send-link buttons stay above the bottom nav.
// the query is height only, because the bottom nav covers the buttons on a short desktop window too.
// a caller that pads its card for santa's feet must add the matching short-screen padding.
// the query is screen only: an arbitrary variant sorts after print:, so without it the short-screen
// spacing would beat the print resets.
export function SeatedSantaEdge({ enabled, className, children }: SeatedSantaEdgeProps) {
    const defaultEnabled = useChristmasThemeActive()
    if (!(enabled ?? defaultEnabled)) return <>{children}</>

    return (
        <div
            className={twMerge(
                'mt-16 pt-12 print:mt-0 print:pt-0 [@media_screen_and_(max-height:740px)]:mt-10 [@media_screen_and_(max-height:740px)]:pt-6',
                className
            )}
        >
            <div className="relative">
                {children}
                {/* mascot seats on the card's top edge (design.md assets: PEANUT_SITTING never floats) */}
                <Image
                    src={PEANUT_SITTING_SANTA}
                    alt=""
                    aria-hidden
                    data-testid="seated-santa-edge"
                    className="pointer-events-none absolute -top-25 left-1/2 z-1 h-auto w-24 -translate-x-1/2 select-none print:hidden [@media_screen_and_(max-height:740px)]:-top-16 [@media_screen_and_(max-height:740px)]:w-16"
                />
            </div>
        </div>
    )
}
