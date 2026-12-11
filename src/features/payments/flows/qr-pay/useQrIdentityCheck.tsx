'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/0_Bruddle/Toast'
import { KycDegradedModal } from '@/components/Kyc/KycDegradedModal'
import { KycRegionRestrictedModal } from '@/components/Kyc/modals/KycRegionRestrictedModal'
import { useAuth } from '@/context/authContext'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useKycDegraded } from '@/hooks/useKycDegraded'
import { useVerification } from '@/hooks/useVerification'
import { resolveQrUnlock } from './qrUnlock'
import { qrVerificationNeedsRestart } from './qrKycGate.utils'

/**
 * The QR ID check started outside /qr-pay (the "Unlock QR code payments" slide
 * and AttentionFlowHost). Routes unverified users and restarts through `/verify`
 * and activates QR in-place via `POST /users/kyc/features/qr/activate` for
 * already-verified users.
 */
export function useQrIdentityCheck(): { start: () => void; modals: ReactNode } {
    const router = useRouter()
    const { fetchUser } = useAuth()
    const { railsForProvider, nextActions } = useCapabilities()
    const { isRegionRestricted } = useIdentityVerification()
    const { identityVerified } = useVerification()
    const isKycDegraded = useKycDegraded()
    const tKyc = useTranslations('kyc')
    const tQrPay = useTranslations('qrPay.kyc')
    const toast = useToast()
    const [showDegraded, setShowDegraded] = useState(false)
    const [showRegionRestricted, setShowRegionRestricted] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const startingRef = useRef(false)
    const mountedRef = useRef(true)

    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    const mantecaRails = railsForProvider('manteca')
    const needsRestart = qrVerificationNeedsRestart({ mantecaRails, nextActions })

    useEffect(() => {
        if (!error) return
        const id = toast.error(error)
        return () => toast.dismiss?.(id)
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per failed start
    }, [error])

    const start = useCallback(() => {
        if (isKycDegraded) {
            setShowDegraded(true)
            return
        }
        if (isRegionRestricted) {
            setShowRegionRestricted(true)
            return
        }
        if (startingRef.current) return
        startingRef.current = true
        setError(null)
        void resolveQrUnlock({
            needsRestart,
            identityVerified,
        })
            .then(async (outcome) => {
                if (!mountedRef.current) return
                if (outcome.action === 'navigate') {
                    router.push(outcome.path)
                } else if (outcome.action === 'refresh') {
                    await fetchUser()
                } else if (outcome.action === 'refused') {
                    setError(tQrPay('blockedDescription'))
                } else {
                    setError(tKyc('errorInitiateFailed'))
                }
            })
            .catch(() => {
                if (mountedRef.current) setError(tKyc('errorInitiateFailed'))
            })
            .finally(() => {
                startingRef.current = false
            })
    }, [fetchUser, identityVerified, isKycDegraded, isRegionRestricted, needsRestart, router, tKyc, tQrPay])

    return {
        start,
        modals: (
            <>
                <KycDegradedModal visible={showDegraded} onClose={() => setShowDegraded(false)} />
                <KycRegionRestrictedModal
                    visible={showRegionRestricted}
                    onClose={() => setShowRegionRestricted(false)}
                />
            </>
        ),
    }
}
