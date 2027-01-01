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
        const previous = memory.activity
        const seen: NonNullable<HomeMemory['activity']> = new Map()
        let first: string | undefined
        let leading = true
        let keepCurrent = false
        for (const [index, { uuid }] of entries.slice(0, ACTIVITY_PAGE_SIZE).entries()) {
            const row = rows.get(uuid)
            if (!row) continue
            // A settled bank deposit can say PAYMENT_PROCESSED. Use its receipt status.
            const settled = row.transactionDetails.status === 'completed' && row.transactionCardType !== 'refund'
            const prior = previous?.get(uuid)
            if (prior) leading = false
            seen.set(uuid, settled ? 'settled' : (prior ?? 'pending'))
            if (!settled || index >= visibleLimit) continue
            if (uuid === arrival) keepCurrent = true
            // A new leading row or a known pending row that just settled can arrive.
            // Older rows exposed at the bottom when another row leaves cannot.
            if (previous && !first && (leading || prior === 'pending')) first = uuid
        }
        // A refresh can drop a settled row and bring it back. Remember at most two pages.
        for (const [id, status] of previous ?? []) {
            if (seen.size >= 2 * ACTIVITY_PAGE_SIZE) break
            if (!seen.has(id)) seen.set(id, status)
        }
        memory.activity = seen
        setArrival(first ?? (keepCurrent ? arrival : undefined))
    }, [memory, entries, rows, visible, visibleLimit, arrival])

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
