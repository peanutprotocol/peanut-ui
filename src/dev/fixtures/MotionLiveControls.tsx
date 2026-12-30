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
        <div className="flex w-full items-center justify-center gap-1 pt-2 pb-2">
            <Button
                size="compact"
                shadowSize="2"
                variant="primary"
                className="w-auto text-label-l"
                onClick={() => void simulate('deposit')}
            >
                Deposit +$24.32
            </Button>
            <Button
                size="compact"
                shadowSize="2"
                variant="secondary"
                className="w-auto text-label-l"
                disabled={needsDeposit}
                onClick={() => void simulate('charge')}
            >
                Card charge −$4.50
            </Button>
        </div>
    )
}
