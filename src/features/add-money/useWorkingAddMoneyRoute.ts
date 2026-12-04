'use client'

import { useMemo } from 'react'
import { useOptionalAuth } from '@/context/authContext'
import { gatingResidenceIso2s } from '@/features/deposit-accounts/residenceGate'
import { useKillSwitches } from '@/features/kill-switches/useKillSwitches'
import { readInformationRequests, withInformationRequests } from '@/services/information-requests'
import { readDeclaredResidence } from '@/utils/declared-residence.storage'
import { useHydrationSnapshot } from '@/utils/native-platform'
import { workingAddMoneyRoute, type WorkingAddMoneyRoute } from './workingRoute'

/**
 * Resolves the best add-money route that works for the signed-in user right now
 * (local ARS/Pix when enabled, else crypto). Returns `null` while the user profile is
 * still loading so callers do not flash a crypto fallback label before local rails arrive.
 * Safe outside AuthProvider: falls back to crypto.
 */
export function useWorkingAddMoneyRoute(options?: {
    excludeCurrency?: string
    returnTo?: string
}): WorkingAddMoneyRoute | null {
    const auth = useOptionalAuth()
    const user = auth?.user
    const isLoadingUser = !!auth?.isFetchingUser && !user
    const { disabledMantecaCurrencies } = useKillSwitches()
    const userId = user?.user?.userId
    const residence = user?.residence
    const rawCapabilities = user?.capabilities
    const localDeclared = useHydrationSnapshot(
        () => readDeclaredResidence(userId),
        () => null
    )
    const residenceIso2s = useMemo(
        () =>
            gatingResidenceIso2s({
                verified: residence?.verified?.country,
                declared: residence ? residence.declared?.country : localDeclared,
            }),
        [residence, localDeclared]
    )
    const report = useMemo(() => {
        const features = rawCapabilities?.features
        if (!features || !rawCapabilities) return features
        const requests = readInformationRequests(rawCapabilities)
        return requests.length ? withInformationRequests(features, requests) : features
    }, [rawCapabilities])

    return useMemo(() => {
        if (isLoadingUser) return null
        return workingAddMoneyRoute({
            report,
            routes: rawCapabilities?.routes,
            residenceIso2s,
            excludeCurrency: options?.excludeCurrency,
            disabledMantecaCurrencies,
            returnTo: options?.returnTo,
        })
    }, [
        isLoadingUser,
        report,
        rawCapabilities?.routes,
        residenceIso2s,
        options?.excludeCurrency,
        disabledMantecaCurrencies,
        options?.returnTo,
    ])
}
