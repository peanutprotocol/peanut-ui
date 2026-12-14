'use client'

import { useCallback } from 'react'
import { useKernelClient } from '@/context/kernelClient.context'
import { PEANUT_WALLET_CHAIN } from '@/constants/zerodev.consts'
import { useZeroDev } from '@/hooks/useZeroDev'
import type { IPeanutUnsignedTransaction } from '@/interfaces/peanut-sdk-types'
import { computeSpendStrategy } from './spendPreflight'
import { takeWarmRead } from './spendWarmup'
import { useSpendWarmup } from './useSpendWarmup'
import { isPreparedUserOpUsable, type PreparedUserOp } from './preparedUserOp'
import { toUserOpCalls } from './userOpCalls'

const CHAIN_ID = PEANUT_WALLET_CHAIN.id.toString()

/**
 * Prepares, while the user reads a review, the op a smart-only spend would sign at the tap
 * (TASK-25863). Reads and a preparation on a preview sponsorship only: no sponsorship policy used, no
 * passkey, no wallet UI, nothing sent. The tap takes the one consuming sponsorship.
 */
export function usePreparedSpend() {
    const { getClientForChain } = useKernelClient()
    const { prepareUserOp } = useZeroDev()
    const { warmSpend } = useSpendWarmup()

    /**
     * The prepared op for these calls, or null: another strategy, demo mode, a wallet not ready, or any
     * failure. Never throws.
     */
    const prepare = useCallback(
        async (
            txs: IPeanutUnsignedTransaction[],
            { requiredUsdcAmount }: { requiredUsdcAmount: bigint }
        ): Promise<PreparedUserOp | null> => {
            try {
                const warm = warmSpend()
                if (!warm) return null
                const smart = await takeWarmRead(warm, warm.client, 'smartBalance')
                if (smart === undefined) return null
                // the spend's own routing: only the wallet's USDC decides smart-only, so the card counts as none
                const strategy = computeSpendStrategy({
                    smart,
                    rain: 0n,
                    amount: requiredUsdcAmount,
                    collateralOnlyAllowed: false,
                })
                if (strategy !== 'smart-only') return null
                return await prepareUserOp(toUserOpCalls(txs), CHAIN_ID, { warm })
            } catch {
                return null
            }
        },
        [warmSpend, prepareUserOp]
    )

    /** Whether the tap may still sign the prepared op as it is: the same signer, and young enough. */
    const isCurrent = useCallback(
        (prepared: PreparedUserOp): boolean => {
            try {
                return isPreparedUserOpUsable(prepared, getClientForChain(CHAIN_ID))
            } catch {
                return false
            }
        },
        [getClientForChain]
    )

    return { prepare, isCurrent }
}
