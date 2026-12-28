'use client'

import { useSyncExternalStore } from 'react'

// at 320x568 even the small santa pushes the share button under the bottom nav
const QUERY = '(max-height: 600px)'

const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(QUERY) : null)

function subscribe(onChange: () => void): () => void {
    const list = query()
    list?.addEventListener('change', onChange)
    return () => list?.removeEventListener('change', onChange)
}

/** False on a screen too short to seat santa above a card with buttons under it. */
export const useRoomForSanta = (): boolean =>
    useSyncExternalStore(
        subscribe,
        () => !query()?.matches,
        () => true
    )
