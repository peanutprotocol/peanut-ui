'use client'

import { useEffect, useRef } from 'react'
import { useIdentityCheckStart } from '@/features/paperwork-verification/useIdentityCheckStart'
import type { VerifySource } from '@/features/paperwork-verification/verifySource'

/**
 * The ID check the Add money drawer's Verify opens: mounts on tap so it starts
 * once and carries any short-circuit modals cleanly.
 */
export function DrawerIdentityCheck({ source, returnTo }: { source: VerifySource; returnTo: () => string }) {
    const identityCheck = useIdentityCheckStart({ source, returnTo })
    const started = useRef(false)
    useEffect(() => {
        if (started.current) return
        started.current = true
        void identityCheck.start()
        // eslint-disable-next-line react-hooks/exhaustive-deps -- one start per tap
    }, [])
    return <>{identityCheck.modals}</>
}
