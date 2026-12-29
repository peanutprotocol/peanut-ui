import { useSyncExternalStore } from 'react'
import { useAnyAppOverlayOpen } from '@/utils/overlay-visibility'

function subscribeVisibility(refresh: () => void) {
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
}
const visible = () => document.visibilityState !== 'hidden'

// A balance or Activity update behind a sheet belongs to the next visible Home.
export function useHomeVisible() {
    const foreground = useSyncExternalStore(subscribeVisibility, visible, () => false)
    const covered = useAnyAppOverlayOpen()
    return foreground && !covered
}
