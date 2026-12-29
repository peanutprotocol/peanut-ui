import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { useAnyAppOverlayOpen } from '@/utils/overlay-visibility'
import { jumpIntoWrapped, waitForGift } from './giftJump'

/** Home settles this long before the gift jumps, so the member sees where it comes from. */
const SETTLE = 250

/**
 * `/home?wrapped=open`, the email and notification link: Home opens Wrapped by itself, through the gift beside Activity.
 * It points at Home and not at `/home/wrapped`, because an installed app that lacks a page reloads its link in a loop.
 */
export function useWrappedArrival(ready: boolean) {
    const { push, prefetch } = useRouter()
    const covered = useAnyAppOverlayOpen()
    const [arrival, setArrival] = useQueryState('wrapped', parseAsStringLiteral(['open']))
    useEffect(() => {
        // a legal or update prompt comes first
        if (!ready || !arrival || covered) return
        let left = false
        prefetch('/home/wrapped')
        void (async () => {
            const gift = await waitForGift(2500, 'home')
            await new Promise((done) => setTimeout(done, SETTLE))
            if (left) return
            // cleared first, so Back from Wrapped lands on a plain Home
            await setArrival(null)
            const open = () => push('/home/wrapped')
            if (gift) await jumpIntoWrapped(gift, open)
            else open()
        })()
        return () => {
            left = true
        }
    }, [ready, arrival, covered, setArrival, push, prefetch])
}
