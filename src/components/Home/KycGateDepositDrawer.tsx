'use client'

import { useEffect, useRef } from 'react'
import { useAuth } from '@/context/authContext'
import { useAddMoneyAction } from '@/features/add-money/drawer/useAddMoneyAction'

/** Opens the gate's crypto Add money drawer (`place: 'kyc_gate'`) from the Home checklist and refreshes /users/me on close. */
export function KycGateDepositDrawer({ targetUsd, onClose }: { targetUsd: number; onClose: () => void }) {
    const { fetchUser } = useAuth()
    const addMoney = useAddMoneyAction({
        place: 'kyc_gate',
        method: 'crypto',
        targetUsd,
        spendableUsd: 0,
        balanceSettled: true,
        step: 'home-checklist',
        urlState: {},
    })

    const openedRef = useRef(false)
    useEffect(() => {
        if (!openedRef.current) {
            openedRef.current = true
            addMoney.openAddMoney()
        }
    }, [addMoney])

    const wasOpen = useRef(false)
    useEffect(() => {
        if (wasOpen.current && !addMoney.isOpen) {
            void Promise.resolve(fetchUser()).catch(() => null)
            onClose()
        }
        wasOpen.current = addMoney.isOpen
    }, [addMoney.isOpen, fetchUser, onClose])

    return addMoney.drawer
}
