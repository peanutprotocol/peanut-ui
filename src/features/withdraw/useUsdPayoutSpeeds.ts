'use client'

import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { UsdPayoutRailFees } from '@/services/services.types'
import type { UsdPayoutFeeQuote } from '@/services/usd-payout-rail-fees'
import { getExternalAccountPaymentRails, getUsdPayoutRailFees, type UsdPayoutSum } from '@/app/actions/offramp'
import {
    usdPayoutSpeedOptions,
    type UsdPayoutFeeParts,
    type UsdPayoutSpeed,
    type UsdPayoutSpeedOption,
} from './usd-payout-speed'

const USD_PAYOUT_RAIL_FEES_QUERY = 'usdPayoutRailFees'

export interface UsdMonthlyAllowance {
    freeMonthlyUsd: string
    freeRemainingUsd: string
    /** The fee above it. */
    fee: UsdPayoutFeeParts
}

/**
 * The speeds a USD withdrawal to this account can take, with their fees
 * (TASK-23054). Reads the backend's fee table and the provider's answer on
 * which rails the account takes. A failed fee read leaves standard ACH alone
 * with no quote, and nothing may be confirmed until `refreshFees` reads one. A
 * failed rail read lets the provider decide at transfer time.
 *
 * `isReady` holds the withdrawal until the speeds on screen are final.
 */
export function useUsdPayoutSpeeds({
    enabled,
    customerId,
    externalAccountId,
    sum,
}: {
    enabled: boolean
    customerId: string | null | undefined
    externalAccountId: string | null | undefined
    /** What the bank must get, or the total: the exact strings create sends. Null while there is none. */
    sum: UsdPayoutSum | null
}): {
    options: UsdPayoutSpeedOption[]
    isReady: boolean
    /** The backend refused the fee on screen: show the one it answered with. */
    applyFreshFee: (speed: UsdPayoutSpeed, fresh: UsdPayoutFeeQuote) => void
    /** Set while the payout fee is on and part of each month is free of it. */
    monthlyAllowance: UsdMonthlyAllowance | null
    /** Read the fees again now, for the review still on screen. */
    refreshFees: () => void
} {
    const queryClient = useQueryClient()
    const sumKey = sum ? new URLSearchParams({ ...sum }).toString() : null
    const fees = useQuery({
        queryKey: [USD_PAYOUT_RAIL_FEES_QUERY, sumKey],
        queryFn: async () => {
            const { data, error } = await getUsdPayoutRailFees(sum ?? undefined)
            if (!data) throw new Error(error ?? 'No payout fees')
            return data
        },
        enabled,
        // a fee that changes meanwhile is caught by the backend (409)
        staleTime: 5 * 60 * 1000,
        // each withdrawal uses up part of the free month, so no fee outlives its review
        gcTime: 0,
        retry: 1,
    })
    const accountRails = useQuery({
        queryKey: ['externalAccountPaymentRails', customerId, externalAccountId],
        queryFn: async () => {
            const { data, error } = await getExternalAccountPaymentRails(customerId!, externalAccountId!)
            if (error) throw new Error(error)
            return data ?? null
        },
        enabled: enabled && !!customerId && !!externalAccountId,
        staleTime: 5 * 60 * 1000,
        retry: 1,
    })

    const options = useMemo(
        () =>
            enabled
                ? usdPayoutSpeedOptions({
                      fees: fees.data,
                      supportedRails: accountRails.data?.supported,
                  })
                : [],
        [enabled, fees.data, accountRails.data]
    )
    const applyFreshFee = useCallback(
        (speed: UsdPayoutSpeed, fresh: UsdPayoutFeeQuote) => {
            const queryKey = [USD_PAYOUT_RAIL_FEES_QUERY, sumKey]
            // no `schedule`: the free part it states is out of date, so the review says nothing until the re-read,
            // and nothing about what same day adds, which the refusal does not state
            queryClient.setQueryData<UsdPayoutRailFees>(queryKey, (table) => ({
                currency: 'USD',
                minimumAfterFeeUsd: table?.minimumAfterFeeUsd ?? '1.00',
                rails: [
                    ...(table?.rails.filter(({ rail }) => rail !== speed) ?? []).map((other) =>
                        other.rail === 'ach_same_day' ? { ...other, railFeeUsd: '0.00' } : other
                    ),
                    {
                        railFeeUsd: '0.00',
                        smallPayoutFeeUsd: '0.00',
                        minimumUsd: '1.00',
                        ...table?.rails.find(({ rail }) => rail === speed),
                        ...(speed === 'ach_same_day' && { railFeeUsd: '0.00' }),
                        rail: speed,
                        ...fresh,
                    },
                ],
            }))
            // the other speeds may cost something else now too
            void queryClient.invalidateQueries({ queryKey })
        },
        [queryClient, sumKey]
    )
    const refreshFees = useCallback(
        () => void queryClient.invalidateQueries({ queryKey: [USD_PAYOUT_RAIL_FEES_QUERY] }),
        [queryClient]
    )
    const schedule = enabled ? fees.data?.schedule : undefined
    const monthlyAllowance =
        schedule?.active && Number(schedule.freeMonthlyUsd) > 0
            ? {
                  freeMonthlyUsd: schedule.freeMonthlyUsd,
                  freeRemainingUsd: schedule.freeRemainingUsd,
                  fee: { percent: schedule.bps / 100, fixedUsd: Number(schedule.flatUsd) },
              }
            : null
    return {
        applyFreshFee,
        refreshFees,
        monthlyAllowance,
        options,
        isReady: !enabled || (!fees.isLoading && !accountRails.isLoading),
    }
}
