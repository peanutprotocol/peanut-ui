'use client'
import { useOptionalAuth } from '@/context/authContext'
import { bridgeTermsToAccept } from '@/utils/bridge-terms.utils'

/**
 * Bridge's documents for the "Set up bank accounts" Accept (TASK-25694): only while the bank feature
 * opens on first use (`ready`), so no Bridge customer exists yet and the acceptance reaches Bridge
 * with the create call. Null otherwise: an existing customer accepts on Bridge's own page.
 */
export function useBankTermsToAccept(): { terms: string; privacy: string } | null {
    const user = useOptionalAuth()?.user
    if (user?.capabilities?.features?.bank?.state !== 'ready') return null
    return bridgeTermsToAccept(user.residence?.verified?.country)
}

/**
 * Bridge's documents for the ID check's terms step, when bank is in its plan (TASK-25694): the
 * approved residence, else the declared one, the same residence the API records the acceptance for.
 */
export function useVerifyTermsToAccept(bankInPlan: boolean): { terms: string; privacy: string } | null {
    const residence = useOptionalAuth()?.user?.residence
    if (!bankInPlan) return null
    return bridgeTermsToAccept(residence?.verified?.country ?? residence?.declared?.country)
}
