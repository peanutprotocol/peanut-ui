'use client'

import { useLayoutEffect, useState } from 'react'
import type { ReportScope } from '@/features/kyc-features/report'
import type { KycActivationFeature } from '@/app/actions/kyc-feature-activation'
import { readStoredValue, removeStoredValue, writeStoredValue } from '@/utils/safe-storage'
import type { useKycFeatureActivation } from './useKycFeatureActivation'

/** The peso account usually opens in seconds; after this the loader gives way to a screen with a way on (TASK-26181). */
export const ARS_SETUP_LOADER_MS = 30_000

// a start this old belongs to an earlier request: the next one gets its own loader
const START_EXPIRY_MS = 24 * 60 * 60_000

const startKey = (userId: string | undefined) => `${userId}:ars-setup-wait-started`

/**
 * Whether the user waits for their peso account, and whether the wait passed `ARS_SETUP_LOADER_MS`. The start
 * is kept on the device, so leaving and coming back continues the same 30 seconds. It never changes how
 * often or how long the account is read: `useKycFeatureActivation` owns that.
 */
export function useArsSetupWait(
    activation: ReturnType<typeof useKycFeatureActivation>,
    feature: KycActivationFeature,
    selectedCurrency: string | undefined,
    scope: ReportScope | undefined,
    /** The outage screen is up: nothing is requested behind it, so a wait neither starts nor ends. */
    degraded: boolean
): { waiting: boolean; takingLong: boolean } {
    const key = startKey(activation.userId)
    const readable = activation.userReady && !degraded
    const isArs =
        feature === 'local' &&
        (selectedCurrency
            ? selectedCurrency === 'ARS'
            : scope?.country === 'AR' || scope?.method === 'BANK_TRANSFER_AR')
    const waiting =
        readable &&
        isArs &&
        !activation.allowed &&
        !activation.reverification &&
        (activation.settling || activation.waiting)
    const decided = readable && isArs && !waiting
    const [takingLong, setTakingLong] = useState(false)

    // a layout effect, so a user who comes back after 30 seconds never sees the loader flash
    useLayoutEffect(() => {
        if (!waiting) {
            setTakingLong(false)
            if (decided) removeStoredValue(key)
            return
        }
        const now = Date.now()
        const kept = Number(readStoredValue(key))
        // a start in the future is a clock that moved back: count again from now
        const startedAt = kept <= now && now - kept < START_EXPIRY_MS ? kept : now
        if (startedAt !== kept) writeStoredValue(key, String(startedAt))
        const left = startedAt + ARS_SETUP_LOADER_MS - now
        setTakingLong(left <= 0)
        if (left <= 0) return
        const timer = setTimeout(() => setTakingLong(true), left)
        return () => clearTimeout(timer)
    }, [waiting, decided, key])

    return { waiting, takingLong: waiting && takingLong }
}
