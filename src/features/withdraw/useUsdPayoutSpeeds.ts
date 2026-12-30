'use client'

import { useCallback, useMemo } from 'react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import type { UsdPayoutRailFees } from '@/services/services.types'
import type { UsdPayoutFeeQuote } from '@/services/usd-payout-rail-fees'
import { getExternalAccountPaymentRails, getUsdPayoutRailFees } from '@/app/actions/offramp'
import { parseUsdAmount } from './amount-validation'
import {
    usdAmountToReceive,
    usdPayoutSpeedOptions,
    type UsdPayoutSpeed,
    type UsdPayoutSpeedOption,
} from './usd-payout-speed'

const USD_PAYOUT_RAIL_FEES_QUERY = 'usdPayoutRailFees'

export interface UsdMonthlyAllowance {
    freeMonthlyUsd: string
    freeRemainingUsd: string
    /** The fee above it, in percent. */
    percent: number
}

/**
 * The speeds a USD withdrawal to this account can take, with their fees
 * (TASK-23054). Reads the backend's fee table and the provider's answer on
 * which rails the account takes. Both reads are optional: a failed one leaves
 * standard ACH alone (no fee table) or lets the provider decide at transfer
 * time (no rail answer). ACH then goes out with no quoted fee, and the backend
 * refuses it when one applies.
 *
 * `isReady` holds the withdrawal until the speeds on screen are final.
 */
export function useUsdPayoutSpeeds({
    enabled,
    customerId,
    externalAccountId,
    amountUsd,
}: {
    enabled: boolean
    customerId: string | null | undefined
    externalAccountId: string | null | undefined
    amountUsd: number
}): {
    options: UsdPayoutSpeedOption[]
    isReady: boolean
    /** The backend refused the fee on screen: show the one it answered with. */
    applyFreshFee: (speed: UsdPayoutSpeed, fresh: UsdPayoutFeeQuote) => void
    /** Set while the payout fee is on and part of each month is free of it. */
    monthlyAllowance: UsdMonthlyAllowance | null
    /** The amount to withdraw so that the bank gets this sum by this speed; null when the table does not list it. */
    amountToReceive: (speed: UsdPayoutSpeed, receivedUsd: number) => string | null
    /** Read the fees again now, for the review still on screen. */
    refreshFees: () => void
} {
    const queryClient = useQueryClient()
    // the exact string create sends, so the fee is for the same amount to the cent
    const amount = parseUsdAmount(String(amountUsd))
    const fees = useQuery({
        queryKey: [USD_PAYOUT_RAIL_FEES_QUERY, amount],
        queryFn: async () => {
            const { data, error } = await getUsdPayoutRailFees(amount ?? undefined)
            if (!data) throw new Error(error ?? 'No payout fees')
            return { ...data, pricedUsd: amountUsd }
        },
        enabled,
        // a new amount keeps the choice on screen while its fees load; `isReady` waits for them
        placeholderData: keepPreviousData,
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

    // the amount the table on hand is for: the one before, while a new one loads
    const pricedUsd = fees.data?.pricedUsd ?? amountUsd
    const options = useMemo(
        () =>
            enabled
                ? usdPayoutSpeedOptions({
                      fees: fees.data,
                      amountUsd: pricedUsd,
                      supportedRails: accountRails.data?.supported,
                  })
                : [],
        [enabled, fees.data, pricedUsd, accountRails.data]
    )
    const applyFreshFee = useCallback(
        (speed: UsdPayoutSpeed, fresh: UsdPayoutFeeQuote) => {
            const queryKey = [USD_PAYOUT_RAIL_FEES_QUERY, amount]
            // no `schedule`: the free part it states is out of date, so the review says nothing until the re-read
            queryClient.setQueryData<UsdPayoutRailFees & { isFromRefusal?: true }>(queryKey, (table) => ({
                currency: 'USD',
                isFromRefusal: true,
                minimumAfterFeeUsd: table?.minimumAfterFeeUsd ?? '1.00',
                rails: [...(table?.rails.filter(({ rail }) => rail !== speed) ?? []), { rail: speed, ...fresh }],
            }))
            // the other speeds may cost something else now too
            void queryClient.invalidateQueries({ queryKey })
        },
        [queryClient, amount]
    )
    const amountToReceive = useCallback(
        (speed: UsdPayoutSpeed, receivedUsd: number) =>
            usdAmountToReceive({ fees: fees.data, speed, amountUsd: pricedUsd, receivedUsd }),
        [fees.data, pricedUsd]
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
                  percent: schedule.bps / 100,
              }
            : null
    return {
        applyFreshFee,
        refreshFees,
        amountToReceive,
        monthlyAllowance,
        options,
        isReady: !enabled || (!fees.isLoading && !fees.isPlaceholderData && !accountRails.isLoading),
    }
}
