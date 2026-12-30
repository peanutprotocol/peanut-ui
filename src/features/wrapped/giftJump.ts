import { useCallback, useEffect, useRef } from 'react'

/** `data-wrapped-gift` marks the picture itself. */
export type GiftSpot = 'home' | 'loading' | 'story'

/** Ignore a repeat tap on this page without blocking the opposite action on the next one. */
export function useGiftNavigation(navigate: () => void) {
    const pending = useRef(false)
    useEffect(() => {
        const path = window.location.pathname
        pending.current = false
        const onPop = () => {
            // Back may change the URL while Next still shows the old close button.
            pending.current = window.location.pathname !== path
        }
        window.addEventListener('popstate', onPop)
        return () => {
            window.removeEventListener('popstate', onPop)
            pending.current = true
        }
    }, [])
    return useCallback(() => {
        if (pending.current) return
        pending.current = true
        navigate()
    }, [navigate])
}
