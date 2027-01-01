'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/0_Bruddle/Button'
import { TRANSACTIONS } from '@/constants/query.consts'

export function MotionLiveControls() {
    const client = useQueryClient()
    const [needsDeposit, setNeedsDeposit] = useState(false)

    const simulate = async (kind: 'deposit' | 'charge') => {
        const { addLiveActivity } = await import('./respond')
        const added = addLiveActivity(kind)
        setNeedsDeposit(!added)
        if (added) void client.invalidateQueries({ queryKey: [TRANSACTIONS] })
    }

    return (
        <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-3 py-2">
            <Button
                size="compact"
                shadowSize="2"
                variant="primary"
                className="mx-0 w-auto px-1.5 text-label-l"
                onClick={() => void simulate('deposit')}
            >
                Deposit +$24.32
            </Button>
            <Button
                size="compact"
                shadowSize="2"
                variant="secondary"
                className="mx-0 w-auto px-1.5 text-label-l"
                disabled={needsDeposit}
                onClick={() => void simulate('charge')}
            >
                Card charge −$4.50
            </Button>
        </div>
    )
}
