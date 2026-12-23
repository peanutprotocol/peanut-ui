'use client'

import { useEffect, useRef } from 'react'
import { useBankSetup } from '../useBankSetup'
import { BankSetupDrawer } from './BankSetupDrawer'

/**
 * Mounted by a bank row's "Set up" tap (a new key per tap): sets bank up at once, or opens Bridge's terms
 * drawer while they are owed. Mounting it only on a tap keeps the rows' screens free of the activation's
 * reads until someone asks.
 */
export function BankSetupLauncher({
    nested = false,
    openPage,
    onDone,
}: {
    nested?: boolean
    /** the page the row opened before (TASK-25694): for an identity of the older flow, which sets nothing up here */
    openPage: () => void
    /** clears the launcher once bank setup settles or the drawer closes, stopping the activation poll */
    onDone?: () => void
}) {
    const bankSetup = useBankSetup(openPage, onDone)
    const started = useRef(false)
    const { start } = bankSetup
    useEffect(() => {
        if (started.current) return
        started.current = true
        start()
    }, [start])
    return bankSetup.drawer ? <BankSetupDrawer nested={nested} {...bankSetup.drawer} /> : null
}
