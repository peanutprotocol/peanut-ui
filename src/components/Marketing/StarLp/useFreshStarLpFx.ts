'use client'

import { useEffect, useState } from 'react'
import type { StarLpFxRate, StarLpFxReading } from './starLp.types'
import { agedStarLpFxReading } from './starLpFx.utils'

/**
 * The page's rate reading, checked against the clock after mount. The star LPs
 * are cached, so the HTML can be older than the tier printed in it. The first
 * render matches the server's; then a rate that has aged out steps down.
 */
export function useFreshStarLpFx(reading: StarLpFxReading): StarLpFxReading {
    const [nowMs, setNowMs] = useState<number | null>(null)
    useEffect(() => setNowMs(Date.now()), [])
    return nowMs === null ? reading : agedStarLpFxReading(reading, nowMs)
}

/** The same check for the pages that print only a live rate: the quote, or `null` once it is no longer live. */
export function useFreshStarLpFxRate(quote: StarLpFxRate | null): StarLpFxRate | null {
    const reading = useFreshStarLpFx(quote ? { tier: 'live', quote } : { tier: 'none', quote: null })
    return reading.tier === 'live' ? reading.quote : null
}
