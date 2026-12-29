'use client'

import { useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { canAnimate, currentMotion, HomeMotion, timing } from '@/components/Global/AppShell/motion'

function subscribeVisibility(refresh: () => void) {
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
}
const visible = () => document.visibilityState !== 'hidden'

export function BalanceAmount({ value, hidden, stale }: { value: string; hidden: boolean; stale: boolean }) {
    const isVisible = useSyncExternalStore(subscribeVisibility, visible, () => false)
    const memory = useContext(HomeMotion)
    const incoming = useRef<HTMLSpanElement>(null)
    const outgoing = useRef<HTMLSpanElement>(null)
    const moving = useRef(false)
    useLayoutEffect(() => {
        if (!memory) return
        const previous = memory.balance
        const interrupted = moving.current
        moving.current = false
        if (hidden) {
            delete memory.balance
            return
        }
        if (stale || !isVisible) return
        memory.balance = value
        const next = incoming.current
        const old = outgoing.current
        if (!next || !old || !previous || previous === value || interrupted || !canAnimate(next)) return
        const { balance } = currentMotion()
        const options = timing('slow', 'settle')
        // The accessible value and the space it needs are final from the first frame.
        old.textContent = previous
        moving.current = true
        const exit = old.animate({ opacity: [1, 0], transform: ['none', 'translateY(-' + balance + 'px)'] }, options)
        const enter = next.animate({ opacity: [0, 1], transform: ['translateY(' + balance + 'px)', 'none'] }, options)
        const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
        const clear = () => {
            old.textContent = ''
            exit.cancel()
            enter.cancel()
            preference.removeEventListener('change', stop)
        }
        const stop = () => {
            moving.current = false
            clear()
        }
        preference.addEventListener('change', stop)
        enter.onfinish = stop
        return clear
    }, [value, hidden, stale, memory, isVisible])

    return (
        <span className="relative text-heading-xl text-foreground-primary">
            <span
                ref={outgoing}
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 whitespace-nowrap opacity-0"
            />
            <span ref={incoming} className="inline-block" aria-live="polite" aria-atomic="true">
                {hidden ? '****' : value}
            </span>
        </span>
    )
}
