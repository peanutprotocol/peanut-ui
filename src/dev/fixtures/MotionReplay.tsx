'use client'

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import { TRANSACTIONS } from '@/constants/query.consts'
import PaymentSuccessView from '@/features/payments/shared/components/PaymentSuccessView'
import { personFrom } from '@/lib/person/person'
import { acquireBottomNavHide } from '@/utils/bottom-nav-visibility'
import { MOTION_EVENTS } from './registry'
import { hasPlayedMotion, settleMotion } from './respond'

export default function MotionReplay({ name, children }: { name: keyof typeof MOTION_EVENTS; children: ReactNode }) {
    const [receipt, showReceipt] = useState(false)
    const client = useQueryClient()

    useEffect(() => {
        if (hasPlayedMotion(name)) return
        const timer = window.setTimeout(() => {
            if (name === 'motion-payment') {
                showReceipt(true)
            } else {
                settleMotion(name)
                void client.invalidateQueries({ queryKey: [TRANSACTIONS] })
            }
        }, 1800)
        return () => window.clearTimeout(timer)
    }, [client, name])

    // Debit only after Home unmounts. PaymentSuccessView invalidates history itself.
    useLayoutEffect(() => {
        if (!receipt) return
        settleMotion(name)
        return acquireBottomNavHide()
    }, [receipt, name])

    if (!receipt) return children
    const { entry } = MOTION_EVENTS['motion-payment']
    return (
        <PaymentSuccessView
            type="SEND"
            recipientType="USERNAME"
            recipient={personFrom(entry.recipientAccount)}
            usdAmount={entry.amount}
            transactionDetails={mapTransactionDataForDrawer(entry).transactionDetails}
            onComplete={() => showReceipt(false)}
        />
    )
}
