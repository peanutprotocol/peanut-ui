'use client'

import { useState } from 'react'
import { useUsdPayoutSpeeds } from '@/features/withdraw/useUsdPayoutSpeeds'
import type { UsdPayoutFeeQuote } from '@/services/usd-payout-rail-fees'

/**
 * The fee on a link claimed to a US bank account (TASK-26216). A signed-in
 * claimer reads it before confirming. The fee table needs a session, so a
 * guest sees it when the backend refuses the first attempt with the numbers.
 * That refusal creates nothing, and the claim goes out only after the guest
 * confirms the fee.
 */
export function useUsdClaimFee({
    enabled,
    isGuest,
    accountId,
    amountUsd,
}: {
    /** The confirm screen is open for a US account. */
    enabled: boolean
    isGuest: boolean
    accountId: string | undefined
    amountUsd: number
}) {
    const { options, isReady } = useUsdPayoutSpeeds({
        enabled: enabled && !isGuest,
        // a link claim always goes out by standard ACH, which every US account takes
        customerId: null,
        externalAccountId: null,
        amountUsd,
    })
    const [refused, setRefused] = useState<{ accountId: string; fee: UsdPayoutFeeQuote } | null>(null)
    const option = options.find(({ speed }) => speed === 'ach')
    const priced: UsdPayoutFeeQuote | null =
        option?.bankReceivesUsd !== undefined && option.feeUsd !== null
            ? { feeUsd: option.feeUsd, bankReceivesUsd: option.bankReceivesUsd }
            : null
    // the backend's answer to the last attempt is newer than the table
    const fee = enabled ? (refused?.accountId === accountId ? (refused?.fee ?? priced) : priced) : null

    return {
        fee,
        isReady,
        /** Set when the link holds less than the fee and the bank minimum need. */
        belowMinimumUsd: option?.block === 'belowMinimum' ? option.minimumUsd : null,
        applyFreshFee: (fresh: UsdPayoutFeeQuote) => accountId && setRefused({ accountId, fee: fresh }),
    }
}
