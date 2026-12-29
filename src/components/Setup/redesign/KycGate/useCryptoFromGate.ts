import { useEffect, useRef, useState } from 'react'
import { askInTurn } from './askCardOrder'
import { afterTap, hear, NOTHING_HEARD } from './cardOrderDecision'

/**
 * "Add crypto" on the gate for a person who may have a card order, from this visit or an earlier one: rule 5 of
 * cardOrderDecision.ts. `step` is the gate's step in the address; a change of it, or leaving, drops the tap.
 */
export function useCryptoFromGate({
    step,
    onGoOn,
    onShowOrder,
}: {
    step: string | null
    onGoOn: () => void
    onShowOrder: () => void
}): { tap: () => void; waiting: boolean; unanswered: boolean } {
    const [waiting, setWaiting] = useState(false)
    const [unanswered, setUnanswered] = useState(false)
    const visit = useRef(0)
    useEffect(
        () => () => {
            visit.current++
            setWaiting(false)
            setUnanswered(false)
        },
        [step]
    )
    const tap = async () => {
        if (waiting) return
        const from = visit.current
        const here = () => visit.current === from
        setWaiting(true)
        const answer = await askInTurn('get', here)
        if (!answer || !here()) return
        const next = afterTap(hear(NOTHING_HEARD, answer.asked, answer.progress), NOTHING_HEARD)
        setWaiting(false)
        setUnanswered(next === 'stay')
        if (next === 'goOn') onGoOn()
        if (next === 'showOrder') onShowOrder()
    }
    return { tap: () => void tap(), waiting, unanswered }
}
