'use client'

import { useContext, useLayoutEffect, useRef } from 'react'
import { useHomeVisible } from '../useHomeVisible'
import { canAnimate, currentMotion, HomeMotion, timing } from '@/components/Global/AppShell/motion'

// The overlay is hidden from assistive technology. The live region keeps the
// complete final amount and reserves its exact width, even while only cents roll.
function movingSuffix(layer: HTMLElement, before: string, after: string) {
    if (before.replace(/[0-9]/g, '#') !== after.replace(/[0-9]/g, '#')) return
    const split = after.split('').findIndex((digit, i) => digit !== before[i])
    if (split <= 0) return
    const from = document.createElement('span')
    const to = document.createElement('span')
    from.className = 'absolute right-0 top-0'
    to.className = 'inline-block'
    from.textContent = before.slice(split)
    to.textContent = after.slice(split)
    layer.replaceChildren(after.slice(0, split), from, to)
    return { from, to }
}

export function BalanceAmount({
    value,
    units,
    hidden,
    settled,
}: {
    value: string
    units: bigint | undefined
    hidden: boolean
    settled: boolean
}) {
    const isVisible = useHomeVisible()
    const memory = useContext(HomeMotion)
    const incoming = useRef<HTMLSpanElement>(null)
    const outgoing = useRef<HTMLSpanElement>(null)
    const moving = useRef(false)
    useLayoutEffect(() => {
        if (!memory || hidden || !isVisible) {
            moving.current = false
            if (memory && hidden) delete memory.balance
            return
        }
        if (!settled) {
            // Never replay an older amount after a provisional debit is visible.
            // An unchanged refresh can still interrupt a running animation.
            if (value !== memory.balance?.text) delete memory.balance
            return
        }
        const previous = memory.balance
        const interrupted = moving.current
        moving.current = false
        memory.balance = { text: value, units }
        const next = incoming.current
        const old = outgoing.current
        if (!next || !old || !previous || previous.text === value || interrupted || !canAnimate(next)) return
        const { balance, roll } = currentMotion()
        const options = timing('slow', 'settle')
        const debit = roll && units !== undefined && previous.units !== undefined && units < previous.units
        const up = 'translateY(-' + balance + ')'
        const down = 'translateY(' + balance + ')'
        const suffix = roll ? movingSuffix(old, previous.text, value) : undefined
        if (suffix) {
            old.style.opacity = '1'
            next.style.opacity = '0'
        } else {
            old.textContent = previous.text
        }
        moving.current = true
        const exit = (suffix?.from ?? old).animate(
            { opacity: [1, 0], transform: ['none', debit ? down : up] },
            { ...options, fill: 'forwards' }
        )
        const enter = (suffix?.to ?? next).animate({ opacity: [0, 1], transform: [debit ? up : down, 'none'] }, options)
        const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
        const clear = () => {
            old.textContent = ''
            if (suffix) {
                old.style.removeProperty('opacity')
                next.style.removeProperty('opacity')
            }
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
    }, [value, units, hidden, settled, memory, isVisible])

    return (
        <span className="app-balance relative text-heading-xl text-foreground-primary">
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
