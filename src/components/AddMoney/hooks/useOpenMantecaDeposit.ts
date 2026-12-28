'use client'

import { mantecaApi } from '@/services/manteca'
import { useQuery } from '@tanstack/react-query'

/**
 * The user's newest unpaid Manteca deposit order in `currency`, or null.
 * A new order makes Manteca cancel the open one, so the amount step offers
 * this order back before the user creates another. `unsettled` says the lookup
 * has not answered yet, or failed: "no open order" is not known then, and the
 * amount step asks again before it creates one.
 */
export function useOpenMantecaDeposit(currency: string | undefined, enabled: boolean) {
    const { data, isFetching, isError, refetch } = useQuery({
        queryKey: ['manteca-open-deposit', currency],
        queryFn: () => mantecaApi.getOpenDeposit(currency!),
        enabled: enabled && !!currency,
        staleTime: 0,
        gcTime: 0,
    })
    const retry = () => {
        void refetch()
    }
    if (!enabled) return { order: null, unsettled: false, hasError: false, retry }
    // a cached order may have expired or been replaced since; only a settled lookup counts
    if (isFetching) return { order: null, unsettled: true, hasError: false, retry }
    if (isError || !data || data.error) return { order: null, unsettled: true, hasError: true, retry }
    return { order: data.data ?? null, unsettled: false, hasError: false, retry }
}
