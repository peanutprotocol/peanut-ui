'use client'

import { useCallback, useState } from 'react'

/**
 * Whether the terms-of-service step for bank rails is on screen.
 *
 * The caller decides that the terms are due, from the capability gate of the
 * account it acts on. This hook reads no gate of its own: "any bank deposit"
 * can be ready while that account still waits for its terms, and the button
 * then does nothing (TASK-26370).
 */
export function useTosGuard() {
    const [showBridgeTos, setShowBridgeTos] = useState(false)
    const openTos = useCallback(() => setShowBridgeTos(true), [])
    const hideTos = useCallback(() => setShowBridgeTos(false), [])

    return { openTos, showBridgeTos, hideTos }
}
