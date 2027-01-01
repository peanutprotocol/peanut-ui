'use client'

import { acquireBottomNavHide } from '@/utils/bottom-nav-visibility'
import { useEffect, useLayoutEffect, useState } from 'react'
import { mapTransactionDataForDrawer } from '@/components/TransactionDetails/transactionTransformer'
import PaymentSuccessView from '@/features/payments/shared/components/PaymentSuccessView'
import { personFrom } from '@/lib/person/person'
import type { MOTION_EVENTS } from './registry'

export function MotionReceipt() {
    const [entry, setEntry] = useState<(typeof MOTION_EVENTS)['motion-payment']['entry']>()
    useLayoutEffect(acquireBottomNavHide, [])
    // The Home amount must stay put until the simulated payment has left Home.
    useEffect(() => {
        let active = true
        void import('./respond').then(({ settleMotion }) => {
            if (active) setEntry(settleMotion('motion-payment'))
        })
        return () => {
            active = false
        }
    }, [])

    if (!entry) return null
    return (
        <PaymentSuccessView
            type="SEND"
            recipientType="USERNAME"
            recipient={personFrom(entry.recipientAccount)}
            usdAmount={entry.amount}
            transactionDetails={mapTransactionDataForDrawer(entry).transactionDetails}
        />
    )
}
