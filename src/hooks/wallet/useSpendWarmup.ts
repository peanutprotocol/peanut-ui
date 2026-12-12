'use client'

import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useKernelClient } from '@/context/kernelClient.context'
import { PEANUT_WALLET_CHAIN } from '@/constants/zerodev.consts'
import { isDemoMode } from '@/utils/demo'
import { fetchLiveSmartUsdcBalance } from './spendPreflight'
import type { SpendWarmup } from './spendWarmup'

/** Starts a read now. A failure, or a throw before it starts, is `undefined`: the spend reads it again. */
function readNow<T>(read: () => Promise<T>): Promise<T | undefined> {
    try {
        return read().catch(() => undefined)
    } catch {
        return Promise.resolve(undefined)
    }
}

/**
 * `warmSpend()` starts, at a Pay tap, the wallet reads a spend makes before its passkey prompt and
 * returns them unawaited (see `SpendWarmup`). Null in demo mode or while the wallet client is not
 * ready: the spend then reads everything itself, as before.
 */
export function useSpendWarmup() {
    const { getClientForChain } = useKernelClient()
    const queryClient = useQueryClient()

    const warmSpend = useCallback((): SpendWarmup | null => {
        if (isDemoMode()) return null
        let client: ReturnType<typeof getClientForChain>
        try {
            client = getClientForChain(PEANUT_WALLET_CHAIN.id.toString())
        } catch {
            return null
        }
        const account = client.account
        if (!account) return null
        const startedAt = Date.now()
        // viem keeps a true answer on the account, so the op's prepare skips its own code read
        if (typeof account.isDeployed === 'function') void readNow(() => account.isDeployed())
        return {
            client,
            startedAt,
            // the routing's own query: the balance on screen refreshes with it
            smartBalance: readNow(() => fetchLiveSmartUsdcBalance(queryClient, account.address)),
            nonce: readNow(() => account.getNonce()),
        }
    }, [getClientForChain, queryClient])

    return { warmSpend }
}
