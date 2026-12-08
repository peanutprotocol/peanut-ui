'use client'

import { useEffect } from 'react'
import { useServerAttention } from '@/features/attention/serverAttention'
import { syncSkanConversion } from '@/utils/skan-conversion'

/**
 * Reports App Store install and first own deposit to SKAdNetwork (TASK-25637).
 * firstDepositReceived is the server's completed ONRAMP or CRYPTO_DEPOSIT fact.
 */
export function useSkanConversion() {
    const firstDepositReceived = useServerAttention()?.facts?.firstDepositReceived
    useEffect(() => {
        void syncSkanConversion(firstDepositReceived)
    }, [firstDepositReceived])
}
