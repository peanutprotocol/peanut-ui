'use client'

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { InitiateKycModal } from '@/components/Kyc/InitiateKycModal'
import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { useQrIdentityCheck } from '@/features/payments/flows/qr-pay/useQrIdentityCheck'
import { usePaperworkVerificationStart } from '@/features/paperwork-verification/usePaperworkVerificationStart'
import type { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useResidenceRestrictions } from '@/hooks/useResidenceRestrictions'
import { buildContactSupportMessage } from '@/utils/contact-support.utils'
import { withReturnTo } from '@/utils/return-to.utils'
import { markVerifySource, type VerifySource } from './verifySource'

/**
 * The one ID-check start, shared by Home's Verify row and the sign-up Celebration. Both open the one verify
 * screen: Verify start on /verify, or over the page for today's check. The caller owns the KYC flow and renders
 * its SumsubKycModals, because Home reuses that flow for its other cards. `modals` holds the start modal and the
 * QR check's modals.
 */
export function useIdentityCheckStart(
    kycFlow: ReturnType<typeof useMultiPhaseKycFlow>,
    {
        replace = false,
        onClose,
        source = 'home',
        returnTo,
    }: {
        /** /verify takes the caller's place (sign-up): Back from it must not reopen the caller */
        replace?: boolean
        /** where the person starts from, for the verification funnel: Home's Verify row unless said */
        source?: VerifySource
        /** after the start modal closes without starting the check (its Remind me later) */
        onClose?: () => void
        /** where /verify ends, read as it opens: a place that holds a task (Add money's step) gets it back */
        returnTo?: () => string | null
    } = {}
): {
    start: () => Promise<void>
    /** the start for a person who asked for QR payments */
    startForQr: () => void
    modals: ReactNode
} {
    const router = useRouter()
    const { user } = useAuth()
    const owner = user?.user.userId
    const currentOwner = useRef(owner)
    currentOwner.current = owner
    const { openSupportWithMessage } = useModalsContext()
    const qrIdentityCheck = useQrIdentityCheck()
    // The start modal is the one the bank and deposit gates use: its outage, region and residence checks run here too.
    const [showInitiateKyc, setShowInitiateKyc] = useState(false)
    // Smart Paperwork Verification users go straight to the question screens,
    // wherever they live: its questions cover every feature the residence opens.
    const opensPaperworkVerification = usePaperworkVerificationStart()
    const restrictions = useResidenceRestrictions()
    const { needsDocumentRestart } = useIdentityVerification()
    const startingRef = useRef(false)
    const start = async () => {
        if (startingRef.current) return
        startingRef.current = true
        try {
            const path = await opensPaperworkVerification()
            if (currentOwner.current !== owner) return
            if (path) {
                const back = path === '/verify' ? returnTo?.() : null
                if (path === '/verify') markVerifySource(source)
                const target = back ? withReturnTo(path, back) : path
                if (replace) router.replace(target)
                else router.push(target)
            }
            // The legacy start is bank-shaped. Where bank rails are closed the
            // card is the door, and where the card is closed too, QR pay is
            // (Hugo, 2026-09-26: QR is open to every verified user).
            else if (!restrictions.banking) setShowInitiateKyc(true)
            else if (!restrictions.card && source !== 'card') router.push('/card')
            // Started on the card page, the card is no door: pushing /card again opened nothing. The document
            // restart is the one legacy step that opens there; anything else is support's (TASK-24764).
            else if (!restrictions.card)
                void (needsDocumentRestart
                    ? kycFlow.handleRestartIdentity()
                    : openSupportWithMessage(buildContactSupportMessage({ userId: user?.user?.userId })))
            else qrIdentityCheck.start()
        } finally {
            startingRef.current = false
        }
    }
    // Where bank and card are both closed, the API refuses a first ID check unless the QR start asked for it
    // (api#2653), so the check begins there. Elsewhere the general start stays: its check covers bank and card too.
    const startForQr = () => {
        if (restrictions.banking && restrictions.card) qrIdentityCheck.start()
        else void start()
    }
    // the SDK takes over the screen; the modal that opened it should not stay behind it
    useEffect(() => {
        if (kycFlow.showWrapper) setShowInitiateKyc(false)
    }, [kycFlow.showWrapper])

    const modals = (
        <>
            <InitiateKycModal
                cooldownActive={!!kycFlow.errorCooldown}
                visible={showInitiateKyc}
                source={source}
                onClose={() => {
                    setShowInitiateKyc(false)
                    onClose?.()
                }}
                // no corridor: the one ID check, the same start the status drawer resumes. An approval with no
                // identity document gets "already approved" from the start route and opens nothing: only the
                // restart reaches the document upload.
                onVerify={() =>
                    void (needsDocumentRestart ? kycFlow.handleRestartIdentity() : kycFlow.handleInitiateKyc())
                }
                onContactSupport={() => {
                    setShowInitiateKyc(false)
                    openSupportWithMessage(buildContactSupportMessage({ userId: user?.user?.userId }))
                }}
                isLoading={kycFlow.isLoading}
                error={kycFlow.error}
            />
            {qrIdentityCheck.modals}
        </>
    )
    return { start, startForQr, modals }
}
