'use client'

import { useOptionalAuth } from '@/context/authContext'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { isDemoMode } from '@/utils/demo'
import { useHydrationSnapshot } from '@/utils/native-platform'
import {
    getKillSwitches,
    hasKillSwitchesAnswered,
    resetKillSwitchesSession,
    startKillSwitches,
    subscribeKillSwitches,
} from './kill-switches-store'
import { maintenanceRedirectTarget } from './kill-switches.utils'
import { useKillSwitches } from './useKillSwitches'

/**
 * Starts the kill-switch fetches, moves the user to /maintenance while full
 * maintenance is on, and back to /home once the API says it is off. Runs in the
 * app, not in proxy.ts, so the native app (a static export with no server) is
 * covered too.
 */
export function useKillSwitchesSync(): void {
    const router = useRouter()
    const pathname = usePathname()
    const { enableFullMaintenance } = useKillSwitches()
    const demoMode = useHydrationSnapshot(isDemoMode, () => false)
    const answered = useSyncExternalStore(subscribeKillSwitches, hasKillSwitchesAnswered, () => false)
    const userId = useOptionalAuth()?.user?.user.userId ?? null
    const prevUserId = useRef<string | null>(null)

    useEffect(() => startKillSwitches(), [])

    // Reset per-user gate/cutoffs and start a fresh fetch on login, logout, or direct account switch.
    useEffect(() => {
        if (userId !== prevUserId.current) {
            prevUserId.current = userId
            void resetKillSwitchesSession(Boolean(userId))
        }
    }, [userId])

    // the hook values only re-run this effect: during hydration they are the server
    // defaults, so the decision reads the live values instead
    useEffect(() => {
        const target = maintenanceRedirectTarget(
            pathname,
            getKillSwitches().enableFullMaintenance,
            isDemoMode(),
            hasKillSwitchesAnswered()
        )
        if (target) router.replace(target)
    }, [pathname, enableFullMaintenance, demoMode, answered, router])
}
