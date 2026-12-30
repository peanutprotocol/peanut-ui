import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { useOverlayVisibility } from '@/utils/overlay-visibility'
import { useHomeCovered } from './useHomeCovered'

/**
 * Email and notification links point to `/home?wrapped=open`. An installed app without the Wrapped page
 * would reload a direct link in a loop.
 */
export function useWrappedArrival(ready: boolean) {
    const { push } = useRouter()
    const covered = useHomeCovered()
    const [arrival, setArrival] = useQueryState('wrapped', parseAsStringLiteral(['open']))
    const [leaving, setLeaving] = useState(false)
    useOverlayVisibility(leaving)

    useEffect(() => {
        if (!ready || !arrival || covered) return
        // Let the prompt manager publish its first decision in the same commit.
        let current = true
        queueMicrotask(() => {
            if (current) setLeaving(true)
        })
        return () => {
            current = false
        }
    }, [ready, arrival, covered])

    // Our own hold covers Home and clearing the URL changes arrival. Neither cancels this navigation.
    useEffect(() => {
        if (!leaving) return
        let current = true
        const cancel = () => {
            current = false
            setLeaving(false)
        }
        window.addEventListener('popstate', cancel)
        // Back should land on Home with the original campaign tags, without opening Wrapped again.
        void setArrival(null).then(() => {
            if (current) push('/home/wrapped')
        })
        return () => {
            current = false
            window.removeEventListener('popstate', cancel)
        }
    }, [leaving, push, setArrival])
}
