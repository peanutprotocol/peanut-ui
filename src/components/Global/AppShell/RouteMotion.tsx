'use client'

import { usePathname } from 'next/navigation'
import { parseAsString, useQueryStates } from 'nuqs'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { canAnimate, entrance, motionStyles, selectMotion, timing } from './motion'

const screenParams = {
    step: parseAsString,
    view: parseAsString,
    method: parseAsString,
    card_step: parseAsString,
    mode: parseAsString,
    motion: parseAsString,
}

// A sibling observer keeps URL reads under Suspense without remounting the page.
// Only animate the committed content. Next owns the stack and every Back event.
export function RouteMotion({ target }: { target: RefObject<HTMLDivElement | null> }) {
    // Native static routes include a trailing slash.
    const path = usePathname()?.replace(/\/+$/, '') ?? ''
    const [{ step: stage, view, method, card_step, mode, motion: selected }] = useQueryStates(screenParams)
    const step = path === '/card' ? card_step : path === '/card/pin' ? mode : (stage ?? view ?? method)
    const last = useRef({ path, step })
    const preset = useRef<{ menu: number; options: ReturnType<typeof timing> } | null>(null)
    useLayoutEffect(() => {
        // Read the CSS tokens once per style, outside the next navigation commit.
        const { menu, duration, ease } = motionStyles[selectMotion(selected)]
        preset.current = { menu, options: timing(duration, ease) }
        return () => {
            delete document.documentElement.dataset.motion
        }
    }, [selected])
    useLayoutEffect(() => {
        const direction = entrance(last.current, { path, step })
        last.current = { path, step }
        const node = target.current
        if (!node || !direction || !preset.current || !canAnimate(node)) return
        const { menu, options } = preset.current
        const x = direction === 'back' ? -menu : menu
        const frames =
            direction === 'fade'
                ? { opacity: [0.86, 1] }
                : { transform: ['translateX(' + x + 'px)', 'none'], opacity: [0.86, 1] }
        const animation = node.animate(frames, options)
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
