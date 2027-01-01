'use client'

import { usePathname } from 'next/navigation'
import { parseAsString, useQueryStates } from 'nuqs'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { canAnimate, entrance, timing } from './motion'

const screenParams = {
    step: parseAsString,
    view: parseAsString,
    method: parseAsString,
    card_step: parseAsString,
    mode: parseAsString,
}

// A sibling observer keeps URL reads under Suspense without remounting the page.
// Only animate the committed content. Next owns the stack and every Back event.
export function RouteMotion({ target }: { target: RefObject<HTMLDivElement | null> }) {
    // Native static routes include a trailing slash.
    const path = usePathname()?.replace(/\/+$/, '') ?? ''
    const [{ step: stage, view, method, card_step, mode }] = useQueryStates(screenParams)
    const step = path === '/card' ? card_step : path === '/card/pin' ? mode : (stage ?? view ?? method)
    const last = useRef({ path, step })
    const options = useRef<ReturnType<typeof timing> | null>(null)
    useLayoutEffect(() => {
        // Scope the CSS to the signed-in app and read the tokens once, outside navigation.
        document.documentElement.dataset.motion = 'pulse'
        options.current = timing('fast', 'settle')
        return () => {
            delete document.documentElement.dataset.motion
        }
    }, [])
    useLayoutEffect(() => {
        const direction = entrance(last.current, { path, step })
        last.current = { path, step }
        const node = target.current
        if (!node || !direction || !options.current || !canAnimate(node)) return
        const x = direction === 'back' ? -12 : 12
        const frames =
            direction === 'fade'
                ? { opacity: [0.86, 1] }
                : { transform: ['translateX(' + x + 'px)', 'none'], opacity: [0.86, 1] }
        const animation = node.animate(frames, options.current)
        const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
        // Only the sideways entrance can widen the scroll area. Restore the
        // page's normal overflow for large text as soon as the motion stops.
        const restore = () => node.removeAttribute('data-menu-slide')
        if (direction !== 'fade') {
            node.setAttribute('data-menu-slide', '')
            animation.onfinish = restore
            animation.oncancel = restore
        }
        const cancel = () => {
            animation.onfinish = null
            animation.oncancel = null
            animation.cancel()
            restore()
        }
        preference.addEventListener('change', cancel)
        return () => {
            preference.removeEventListener('change', cancel)
            cancel()
        }
    }, [path, step, target])
    return null
}
