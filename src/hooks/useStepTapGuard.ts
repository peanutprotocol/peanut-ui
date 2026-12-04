'use client'

import { useEffect, useRef } from 'react'

/** A double tap's second tap lands within about 300 ms of the first. */
export const STEP_TAP_GUARD_MS = 500
/** A finger that taps twice lands within a few pixels; a tap on another control lands further away. */
const SAME_SPOT_PX = 40

interface TapLike {
    isTrusted: boolean
    clientX: number
    clientY: number
}

/**
 * Drops the second tap of a double tap when the first one changed the step: without this, the second tap
 * lands on whatever the next screen shows at that spot (blind QA, Release 171: Continue on "About you",
 * then "Change your country of residence" on the address step).
 *
 * Only trusted taps count: a click dispatched by code (a test, a form's implicit submit) is never dropped.
 */
export function createStepTapGuard(now: () => number = () => performance.now()) {
    let lastTap: { x: number; y: number; at: number } | null = null
    let armed: { x: number; y: number; until: number } | null = null

    return {
        /** The step changed: a tap that just happened here may not land again on the next screen. */
        arm() {
            if (lastTap && now() - lastTap.at < STEP_TAP_GUARD_MS) {
                armed = { x: lastTap.x, y: lastTap.y, until: lastTap.at + STEP_TAP_GUARD_MS }
            }
        },
        /** Returns true when the tap must be swallowed. */
        isCarriedTap(tap: TapLike): boolean {
            if (!tap.isTrusted) return false
            const at = now()
            if (armed && at < armed.until && Math.hypot(tap.clientX - armed.x, tap.clientY - armed.y) <= SAME_SPOT_PX) {
                return true
            }
            armed = null
            lastTap = { x: tap.clientX, y: tap.clientY, at }
            return false
        },
    }
}

/** Swallows a double tap's second tap when the first one moved the flow to `stepKey`'s next value. */
export function useStepTapGuard(stepKey: string | number): void {
    const guardRef = useRef<ReturnType<typeof createStepTapGuard> | null>(null)
    if (!guardRef.current && typeof window !== 'undefined') guardRef.current = createStepTapGuard()

    const firstKey = useRef(true)
    useEffect(() => {
        if (firstKey.current) {
            firstKey.current = false
            return
        }
        guardRef.current?.arm()
    }, [stepKey])

    useEffect(() => {
        const guard = guardRef.current
        if (!guard) return
        // Capture on window runs before React's root listeners, so the swallowed tap reaches no handler.
        const onClick = (event: MouseEvent) => {
            if (!guard.isCarriedTap(event)) return
            event.preventDefault()
            event.stopImmediatePropagation()
        }
        window.addEventListener('click', onClick, true)
        return () => window.removeEventListener('click', onClick, true)
    }, [])
}
