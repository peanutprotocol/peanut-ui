'use client'

import { useEffect, useState, type RefObject } from 'react'

export type HelperClearance = 'bottom-nav' | 'footer' | 'setup-footer'

/** Where the helper stands; the footprint probe uses the same classes, so the two never drift apart. */
export const HELPER_POSITION_CLASS = 'fixed right-3 md:right-6'

/** Offset bottom clearance so Peanut always docks cleanly above BottomNav or a pinned CTA footer. */
export const HELPER_CLEARANCE_CLASS: Record<HelperClearance, string> = {
    'bottom-nav': 'bottom-[calc(5.5rem_+_var(--safe-bottom))]',
    footer: 'bottom-[calc(6.5rem_+_var(--safe-bottom))]',
    'setup-footer': 'bottom-[calc(9.5rem_+_var(--safe-bottom))]',
}

/** The landed helper's size: the waving mascot alone, or the mascot with its speech bubble. */
export const HELPER_FOOTPRINT_SIZE_CLASS: Record<'stuck' | 'whimsy', string> = {
    whimsy: 'h-24 w-20',
    stuck: 'h-[7.75rem] w-[min(20.75rem,calc(100vw-1.5rem))]',
}

/** Anything a tap or a focus can land on. The helper must never sit on one of these (blind QA, Release 171). */
const ACTIONABLE_SELECTOR = [
    'a[href]',
    'button',
    'input:not([type="hidden"])',
    'select',
    'textarea',
    'summary',
    '[contenteditable="true"]',
    '[role="button"]',
    '[role="link"]',
    '[role="checkbox"]',
    '[role="switch"]',
    '[role="tab"]',
    '[role="combobox"]',
    '[role="option"]',
].join(',')

const ROOM_GAP_PX = 16

/** Smaller boxes are visually hidden controls (`sr-only` inputs), not something a finger can hit. */
const MIN_VISIBLE_PX = 4

interface Box {
    top: number
    right: number
    bottom: number
    left: number
}

const intersects = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/**
 * Whether any visible control sits inside the helper's footprint. The helper's own controls carry
 * `data-stuck-ignore`, so the helper never counts itself.
 */
export function footprintCoversActionable(footprint: Box, root: ParentNode = document): boolean {
    for (const el of root.querySelectorAll<HTMLElement>(ACTIONABLE_SELECTOR)) {
        if (el.closest('[data-stuck-ignore="true"]')) continue
        const rect = el.getBoundingClientRect()
        if (rect.width < MIN_VISIBLE_PX || rect.height < MIN_VISIBLE_PX) continue
        if (intersects(rect, footprint)) return true
    }
    return false
}

/**
 * Tracks whether the helper's footprint (an invisible probe at the helper's exact position) covers a control,
 * and how much empty room the page's end needs so that, scrolled there, nothing sits under the footprint.
 * The probe, not the helper, is measured: it exists in both arms and does not vanish when the helper hides,
 * so hiding can never flip the answer and make the helper flicker.
 */
export function useFootprintCoversActionable(
    probeRef: RefObject<HTMLElement | null>,
    enabled: boolean,
    recheckKey: unknown
): { coversContent: boolean; roomPx: number } {
    const [covers, setCovers] = useState(false)
    const [roomPx, setRoomPx] = useState(0)

    useEffect(() => {
        if (!enabled || typeof window === 'undefined') {
            setCovers(false)
            return
        }
        let frame: number | undefined
        const measure = () => {
            frame = undefined
            const probe = probeRef.current
            if (!probe) {
                setCovers(false)
                return
            }
            const rect = probe.getBoundingClientRect()
            setCovers(footprintCoversActionable(rect))
            // from the footprint's top edge to the bottom of the screen, plus a gap
            setRoomPx(Math.max(0, Math.ceil(window.innerHeight - rect.top)) + ROOM_GAP_PX)
        }
        const schedule = () => {
            if (frame === undefined) frame = window.requestAnimationFrame(measure)
        }
        measure()
        // `scroll` does not bubble: capture catches `#scrollable-content`. A tap can expand rows under the helper.
        document.addEventListener('scroll', schedule, { capture: true, passive: true })
        window.addEventListener('resize', schedule, { passive: true })
        window.addEventListener('click', schedule, { passive: true })
        // A response can render a control under the helper with no scroll or tap (Chip on ui#4439).
        const mutations = new MutationObserver(schedule)
        mutations.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'hidden', 'disabled'],
        })
        return () => {
            mutations.disconnect()
            if (frame !== undefined) window.cancelAnimationFrame(frame)
            document.removeEventListener('scroll', schedule, { capture: true })
            window.removeEventListener('resize', schedule)
            window.removeEventListener('click', schedule)
        }
    }, [probeRef, enabled, recheckKey])

    return { coversContent: covers, roomPx }
}
