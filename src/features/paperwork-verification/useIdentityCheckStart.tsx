'use client'

import { type ReactNode, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { KycDegradedModal } from '@/components/Kyc/KycDegradedModal'
import { KycRegionRestrictedModal } from '@/components/Kyc/modals/KycRegionRestrictedModal'
import { useAuth } from '@/context/authContext'
import { paperworkVerificationRestartPath } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { usePaperworkVerificationStart } from '@/features/paperwork-verification/usePaperworkVerificationStart'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useKycDegraded } from '@/hooks/useKycDegraded'
import { withReturnTo } from '@/utils/return-to.utils'
import { markVerifySource, type VerifySource } from './verifySource'

/**
 * The one ID-check start, shared by Home's Verify row, sign-up Celebration,
 * verification drawers, and "verify first" gates. Every eligible user enters
 * `/verify` (or `/verify?step=id&restart=1` when identity documents need
 * replacement); verification outage and restricted-region states short-circuit
 * into their dedicated drawers.
 */
export function useIdentityCheckStart({
    replace = false,
    onClose,
    source = 'home',
    returnTo,
}: {
    /** /verify takes the caller's place (sign-up): Back from it must not reopen the caller */
    replace?: boolean
    /** where the person starts from, for the verification funnel: Home's Verify row unless said */
    source?: VerifySource
    /** after a short-circuit modal closes without starting the check */
    onClose?: () => void
    /** where /verify ends, read as it opens: a place that holds a task (Add money's step) gets it back */
    returnTo?: () => string | null
} = {}): {
    start: () => Promise<void>
    modals: ReactNode
} {
    const router = useRouter()
    const { user } = useAuth()
    const owner = user?.user.userId
    const currentOwner = useRef(owner)
    currentOwner.current = owner
    const [showDegraded, setShowDegraded] = useState(false)
    const [showRegionRestricted, setShowRegionRestricted] = useState(false)
    const isKycDegraded = useKycDegraded()
    const opensPaperworkVerification = usePaperworkVerificationStart()
    const { isRegionRestricted, needsDocumentRestart } = useIdentityVerification()
    const startingRef = useRef(false)

    const navigate = (target: string) => {
        if (replace) router.replace(target)
        else router.push(target)
    }

    const start = async () => {
        if (startingRef.current) return
        startingRef.current = true
        try {
            if (isKycDegraded) {
                setShowDegraded(true)
                return
            }
            if (isRegionRestricted) {
                setShowRegionRestricted(true)
                return
            }
            if (needsDocumentRestart) {
                navigate(paperworkVerificationRestartPath())
                return
            }
            const path = await opensPaperworkVerification()
            if (currentOwner.current !== owner) return
            const resolved = path ?? '/verify'
            const back = resolved === '/verify' ? returnTo?.() : null
            if (resolved === '/verify') markVerifySource(source)
            navigate(back ? withReturnTo(resolved, back) : resolved)
        } finally {
            startingRef.current = false
        }
    }

    const closeModals = () => {
        setShowDegraded(false)
        setShowRegionRestricted(false)
        onClose?.()
    }

    const modals = (
        <>
            <KycDegradedModal visible={showDegraded} onClose={closeModals} />
            <KycRegionRestrictedModal visible={showRegionRestricted} onClose={closeModals} />
        </>
    )
    return { start, modals }
}
