import { useLayoutEffect, useState, type AnimationEvent } from 'react'
import type { HomeMemory } from '@/components/Global/AppShell/motion'
import { ACTIVITY_PAGE_SIZE } from './applyActivityUpdate'
import type { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { useHomeVisible } from './useHomeVisible'

// Home keeps its last seen entries across routes. Full Activity watches its first page
// only while open. Loading old pages and returning from a receipt are not new payments.
export function useActivityArrival(
    memory: HomeMemory | null,
    entries: readonly { uuid: string }[] | undefined,
    rows: ReadonlyMap<string, ReturnType<typeof mapTransactionDataForDrawer>>,
    visibleLimit: number = ACTIVITY_PAGE_SIZE
) {
    const visible = useHomeVisible()
    const [arrival, setArrival] = useState<string>()
    useLayoutEffect(() => {
        if (!memory || !entries || !visible) {
            setArrival(undefined)
            return
        }
        // Use the status on the receipt. A settled bank deposit can say PAYMENT_PROCESSED.
        const seen = new Set<string>()
        for (const { uuid } of entries.slice(0, ACTIVITY_PAGE_SIZE)) {
            const row = rows.get(uuid)
            if (row?.transactionDetails.status === 'completed' && row.transactionCardType !== 'refund') seen.add(uuid)
        }
        const displayed = entries
            .slice(0, visibleLimit)
            .map((row) => row.uuid)
            .filter((id) => seen.has(id))
        const previous = memory.activity
        const first = previous && displayed.find((id) => !previous.has(id))
        // A refresh can drop a settled row and bring it back. Remember at most two pages.
        for (const id of previous ?? []) {
            if (seen.size >= 2 * ACTIVITY_PAGE_SIZE) break
            seen.add(id)
        }
        memory.activity = seen
        setArrival((current) => first ?? (current && displayed.includes(current) ? current : undefined))
    }, [memory, entries, rows, visible, visibleLimit])

    useLayoutEffect(() => {
        if (!arrival) return
        const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
        const clear = () => setArrival(undefined)
        if (!preference || preference.matches) return clear()
        preference.addEventListener('change', clear)
        return () => preference.removeEventListener('change', clear)
    }, [arrival])

    const onAnimationEnd = (event: AnimationEvent) => {
        if (event.animationName === 'app-arrival') setArrival(undefined)
    }
    return { arrival, onAnimationEnd }
}
