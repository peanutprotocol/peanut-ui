'use client'

import { usePathname } from 'next/navigation'
import { parseAsString, useQueryStates } from 'nuqs'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { canAnimate, currentMotion, entrance, selectMotion, timing } from './motion'

const screenParams = { step: parseAsString, view: parseAsString, method: parseAsString, motion: parseAsString }

// A sibling observer keeps URL reads under Suspense without remounting the page.
// Only animate the committed content. Next owns the stack and every Back event.
export function RouteMotion({ target }: { target: RefObject<HTMLDivElement | null> }) {
    // Native static routes include a trailing slash.
    const path = usePathname()?.replace(/\/+$/, '') ?? ''
    const [{ step: stage, view, method, motion: selected }] = useQueryStates(screenParams)
    const step = stage ?? view ?? method
    const last = useRef({ path, step })
    useLayoutEffect(() => {
        selectMotion(selected)
        return () => {
            delete document.documentElement.dataset.motion
        }
    }, [selected])
    useLayoutEffect(() => {
        const direction = entrance(last.current, { path, step })
        last.current = { path, step }
        const node = target.current
        if (!node || !direction || !canAnimate(node)) return
        const { menu, duration, ease } = currentMotion()
        const x = direction === 'back' ? -menu : menu
        const frames =
            direction === 'fade'
                ? { opacity: [0.86, 1] }
                : { transform: ['translateX(' + x + 'px)', 'none'], opacity: [0.86, 1] }
        const animation = node.animate(frames, timing(duration, ease))
        const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
        const cancel = () => animation.cancel()
        preference.addEventListener('change', cancel)
        return () => {
            preference.removeEventListener('change', cancel)
            cancel()
        }
    }, [path, step, target])
    return null
}
