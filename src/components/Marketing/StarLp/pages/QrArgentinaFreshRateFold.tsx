'use client'

import { useFreshStarLpFx } from '@/components/Marketing/StarLp/useFreshStarLpFx'
import { QrArgentinaRateFold } from './QrArgentinaRateFold'
import type { QrArgentinaRateFoldProps } from './qrArgentina.types'

/** The rate fold on the cached live page. The preview page renders the fold itself, with fixed old quotes. */
export function QrArgentinaFreshRateFold({ usdArs }: QrArgentinaRateFoldProps) {
    return <QrArgentinaRateFold usdArs={useFreshStarLpFx(usdArs)} />
}
