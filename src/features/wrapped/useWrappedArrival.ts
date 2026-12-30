import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { useOverlayVisibility } from '@/utils/overlay-visibility'
import { jumpIntoWrapped, waitForGift } from './giftJump'
import { useHomeCovered } from './useHomeCovered'

/** Home settles this long before the gift jumps, so the member sees where it comes from. */
const SETTLE = 250

/**
 * `/home?wrapped=open`, the email and notification link: Home opens Wrapped by itself, through the gift beside Activity.
 * It points at Home and not at `/home/wrapped`, because an installed app that lacks a page reloads its link in a loop.
 */
export function useWrappedArrival(ready: boolean) {
    const { push, prefetch } = useRouter()
    const covered = useHomeCovered()
    const [arrival, setArrival] = useQueryState('wrapped', parseAsStringLiteral(['open']))
    // from here on Home may not open a prompt: it would land on top of Wrapped
    const [leaving, setLeaving] = useState(false)
    useOverlayVisibility(leaving)
    useEffect(() => {
        // a prompt that is chosen by now comes first; a later one waits for the next visit to Home
        if (!ready || !arrival || covered) return
        let left = false
        prefetch('/home/wrapped')
        void (async () => {
            await waitForGift(2500, 'home')
            await new Promise((done) => setTimeout(done, SETTLE))
            if (left) return
            setLeaving(true)
            // cleared first, so Back from Wrapped lands on a plain Home
            await setArrival(null)
            const open = () => push('/home/wrapped')
            // only now: Activity draws a new gift when its history loads
            const gift = await waitForGift(0, 'home')
            if (!gift) return open()
            const stayed = await jumpIntoWrapped(gift, open)
            if (stayed) setLeaving(false)
        })()
        return () => {
            left = true
        }
    }, [ready, arrival, covered, setArrival, push, prefetch])
}
