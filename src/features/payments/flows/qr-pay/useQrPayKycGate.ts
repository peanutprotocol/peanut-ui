'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useToast } from '@/components/0_Bruddle/Toast'
import { QrKycState } from '@/constants/kyc.consts'
import { useAuth } from '@/context/authContext'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import { useVerification } from '@/hooks/useVerification'
import { currentReverificationDestination } from '@/utils/kyc-reverification'
import { resolveQrUnlock } from './qrUnlock'
import { qrIdentityRestartReason, qrVerificationNeedsRestart, selectQrKycGate } from './qrKycGate.utils'

// The QR-pay KYC gate: the API's QR answer (`capabilities.features.qr`), via selectQrKycGate.
export function useQrPayKycGate() {
    const router = useRouter()
    const { capabilities, railsForProvider, nextActions, isLoading: isLoadingCapabilities } = useCapabilities()
    const { isTerminalFailure } = useIdentityVerification()
    const { identityVerified } = useVerification()
    const { user, fetchUser } = useAuth()
    const tKyc = useTranslations('kyc')
    const tQrPay = useTranslations('qrPay.kyc')

    // On public routes (qr-pay) auth still auto-fetches via React Query, but trigger a one-shot
    // fetch if we landed with no user and nothing in flight, mirroring the old hook's fallback.
    const hasRequestedUserFetchRef = useRef(false)
    const [userFetchSettled, setUserFetchSettled] = useState(false)
    useEffect(() => {
        if (!user && !isLoadingCapabilities && !hasRequestedUserFetchRef.current) {
            hasRequestedUserFetchRef.current = true
            void fetchUser().finally(() => setUserFetchSettled(true))
        }
    }, [user, isLoadingCapabilities, fetchUser])

    const { kycGateState, qrKycUserMessage, qrKycActionKey } = useMemo(
        () =>
            selectQrKycGate({
                isLoading: isLoadingCapabilities || (!user && !userFetchSettled),
                features: capabilities.features,
                nextActions,
                rails: capabilities.rails,
            }),
        [isLoadingCapabilities, capabilities.features, capabilities.rails, nextActions, user, userFetchSettled]
    )

    const shouldBlockPay = kycGateState !== QrKycState.PROCEED_TO_PAY

    const sumsubFlow = useSumsubKycFlow({})
    const [isUnlocking, setIsUnlocking] = useState(false)
    const [unlockError, setUnlockError] = useState<string | null>(null)
    const [isQrUnlockRefused, setIsQrUnlockRefused] = useState(false)
    const mountedRef = useRef(true)
    useEffect(() => {
        mountedRef.current = true
        return () => {
            mountedRef.current = false
        }
    }, [])

    const needsIdentityRestart = useMemo(
        () => qrVerificationNeedsRestart({ mantecaRails: railsForProvider('manteca'), nextActions }),
        [railsForProvider, nextActions]
    )
    const identityRestartReason = useMemo(
        () => qrIdentityRestartReason({ mantecaRails: railsForProvider('manteca'), nextActions }),
        [railsForProvider, nextActions]
    )

    const startVerification = useCallback(() => {
        if (isUnlocking || isQrUnlockRefused) return
        setIsUnlocking(true)
        setUnlockError(null)
        void resolveQrUnlock({
            needsRestart: needsIdentityRestart,
            identityVerified,
            returnTo: currentReverificationDestination(),
        })
            .then(async (outcome) => {
                if (!mountedRef.current) return
                if (outcome.action === 'navigate') {
                    router.push(outcome.path)
                } else if (outcome.action === 'refresh') {
                    await fetchUser()
                } else if (outcome.action === 'refused') {
                    setIsQrUnlockRefused(true)
                    setUnlockError(tQrPay('blockedDescription'))
                } else {
                    setUnlockError(tKyc('errorInitiateFailed'))
                }
            })
            .catch(() => {
                if (mountedRef.current) setUnlockError(tKyc('errorInitiateFailed'))
            })
            .finally(() => {
                if (mountedRef.current) setIsUnlocking(false)
            })
    }, [fetchUser, identityVerified, isQrUnlockRefused, isUnlocking, needsIdentityRestart, router, tKyc, tQrPay])

    // No QR screen has room for an inline error, so a failed start is a toast:
    // never a tap that does nothing.
    const toast = useToast()
    const startError = unlockError ?? sumsubFlow.error
    useEffect(() => {
        if (!startError || isQrUnlockRefused) return
        const id = toast.error(startError)
        return () => toast.dismiss?.(id)
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once per failed start
    }, [startError, isQrUnlockRefused])

    useEffect(() => {
        if (kycGateState !== QrKycState.PROCEED_TO_PAY) return
        if (sumsubFlow.showWrapper || sumsubFlow.isModalOpen) {
            sumsubFlow.completeFlow()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kycGateState, sumsubFlow.showWrapper, sumsubFlow.isModalOpen, sumsubFlow.completeFlow])

    return {
        kycGateState,
        qrKycUserMessage,
        qrKycActionKey,
        shouldBlockPay,
        isTerminalFailure,
        needsIdentityRestart,
        identityRestartReason,
        isUnlocking,
        unlockError,
        isQrUnlockRefused,
        isQrUnlockBlocked: isQrUnlockRefused,
        startVerification,
        sumsubFlow,
    }
}
