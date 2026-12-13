'use client'

import { LandingAppLink } from '@/components/LandingPage/LandingAppLink'
import { CTA_MOTION } from '@/components/Marketing/constants'
import { MIGRATION_SURFACES } from '@/constants/migration.consts'
import { twMerge } from '@/utils/tw'
import { COLOURED_GROUNDS } from './starLp.consts'
import type { StarLpCtaProps } from './starLp.types'

/**
 * The star-LP CTA: the DS large Button sized to its label, with the marketing
 * motion layer. White secondary on a coloured band, pink primary on cream,
 * white and black (design.md § marketing components). It leads to the app
 * through LandingAppLink, so it needs StarLpPage's AppModalProvider above it.
 */
export function StarLpCta({
    ground,
    children,
    qrPlacement,
    surface = MIGRATION_SURFACES.STAR_LP,
    className,
}: StarLpCtaProps) {
    return (
        <LandingAppLink
            surface={surface}
            qrPlacement={qrPlacement}
            variant={COLOURED_GROUNDS.includes(ground) ? 'secondary' : 'primary'}
            size="large"
            className={twMerge('w-fit', CTA_MOTION, className)}
        >
            {children}
        </LandingAppLink>
    )
}
