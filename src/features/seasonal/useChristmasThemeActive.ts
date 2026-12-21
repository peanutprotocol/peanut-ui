'use client'

import { useSyncExternalStore } from 'react'
import { isChristmasThemeActive, nextChristmasThemeBoundaryMs } from './christmas'

const MAX_TIMEOUT_MS = 2_147_483_647

const getClientSnapshot = () => isChristmasThemeActive()
const getServerSnapshot = () => false

function subscribeToChristmasBoundary(onStoreChange: () => void): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined

    const arm = () => {
        const nextBoundary = nextChristmasThemeBoundaryMs()
        if (nextBoundary === null) return

        const remaining = Math.max(0, nextBoundary - Date.now())
        // clamp to max 32-bit timer delay so waits longer than ~24.8 days re-arm instead of firing immediately
        const delay = Math.min(remaining, MAX_TIMEOUT_MS)
        timer = setTimeout(() => {
            timer = undefined
            if (Date.now() >= nextBoundary) {
                onStoreChange()
            }
            arm()
        }, delay)
    }

    arm()

    return () => {
        if (timer !== undefined) clearTimeout(timer)
    }
}

// reads the christmas window only on the client so ssr and hydration never diverge, and updates open pages at window boundaries
export function useChristmasThemeActive(): boolean {
    return useSyncExternalStore(subscribeToChristmasBoundary, getClientSnapshot, getServerSnapshot)
}
