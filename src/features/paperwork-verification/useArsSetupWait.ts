'use client'

import { useLayoutEffect, useState } from 'react'
import type { ReportScope } from '@/features/kyc-features/report'
import type { KycActivationFeature } from '@/app/actions/kyc-feature-activation'
import { getFromLocalStorage, saveToLocalStorage } from '@/utils/general.utils'
import type { useKycFeatureActivation } from './useKycFeatureActivation'

/** The peso account usually opens in seconds; after this the loader gives way to a screen with a way on (TASK-26181). */
export const ARS_SETUP_LOADER_MS = 30_000

const startKey = (userId: string | undefined) => `${userId}:ars-setup-wait-started`

function forgetStart(key: string) {
    try {
        localStorage.removeItem(key)
    } catch {
        // storage blocked: nothing was kept either
    }
}

/**
 * Whether the user waits for their peso account, and whether the wait passed `ARS_SETUP_LOADER_MS`. The start
 * is kept on the device, so leaving and coming back continues the same 30 seconds. It never changes how
 * often or how long the account is read: `useKycFeatureActivation` owns that.
 */
export function useArsSetupWait(
    activation: ReturnType<typeof useKycFeatureActivation>,
    feature: KycActivationFeature,
    selectedCurrency: string | undefined,
    scope: ReportScope | undefined
): { waiting: boolean; takingLong: boolean } {
    const key = startKey(activation.userId)
    const isArs =
        feature === 'local' &&
        (selectedCurrency
            ? selectedCurrency === 'ARS'
            : scope?.country === 'AR' || scope?.method === 'BANK_TRANSFER_AR')
    const waiting =
        isArs && !activation.allowed && !activation.reverification && (activation.settling || activation.waiting)
    const decided = isArs && activation.userReady && !waiting
    const [takingLong, setTakingLong] = useState(false)

    // a layout effect, so a user who comes back after 30 seconds never sees the loader flash
    useLayoutEffect(() => {
        if (!waiting) {
            setTakingLong(false)
            if (decided) forgetStart(key)
            return
        }
        const now = Date.now()
        const kept = Number(getFromLocalStorage(key))
        // a start in the future is a clock that moved back: count again from now
        const startedAt = kept > 0 && kept <= now ? kept : now
        if (startedAt !== kept) saveToLocalStorage(key, startedAt)
        const left = startedAt + ARS_SETUP_LOADER_MS - now
        setTakingLong(left <= 0)
        if (left <= 0) return
        const timer = setTimeout(() => setTakingLong(true), left)
        return () => clearTimeout(timer)
    }, [waiting, decided, key])

    return { waiting, takingLong: waiting && takingLong }
}
