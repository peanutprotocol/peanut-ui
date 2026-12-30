'use client'

import { useEffect, useState } from 'react'

/**
 * "Withdraw $<balance>" on an amount step moves on in the same tap (Kush, TASK-25467). The tap fills the
 * amount; once a render shows it no longer short, the step's own continue runs with that render's state,
 * so it sees the filled amount and its own checks. A new `editCount` is an amount the user typed since: the
 * tap no longer stands. Returns what the tap calls after it fills.
 */
export function useContinueAfterBalance(short: boolean, onContinue: (() => void) | undefined, editCount = 0) {
    // the edit count at the tap, so the render of an edit already sees the tap as gone
    const [armedAt, setArmedAt] = useState<number | null>(null)
    const armed = armedAt === editCount
    useEffect(() => {
        if (!armed || short) return
        setArmedAt(null)
        onContinue?.()
    }, [armed, short, onContinue])
    // ponytail: a fill lands in a render or two; an amount still short after 2 s (the balance moved) never
    // continues later on a typed amount
    useEffect(() => {
        if (!armed) return
        const id = setTimeout(() => setArmedAt(null), 2000)
        return () => clearTimeout(id)
    }, [armed])
    return () => {
        if (onContinue) setArmedAt(editCount)
    }
}
