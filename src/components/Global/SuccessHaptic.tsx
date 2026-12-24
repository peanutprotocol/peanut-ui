'use client'

import { useEffect } from 'react'
import { notifyHaptic } from '@/utils/haptics'

/**
 * The success buzz of a money success screen, fired once on mount. Render it beside
 * the screen's success sound: the screen is the one owner of the buzz, so the flow
 * that leads to it must not buzz too.
 */
export const SuccessHaptic = () => {
    useEffect(() => notifyHaptic('success'), [])
    return null
}
