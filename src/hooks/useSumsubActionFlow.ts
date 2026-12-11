import { useState, useCallback, useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { identityStartRefusalPath } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { useAuth } from '@/context/authContext'
import type { FeatureReverificationConflict } from '@/app/actions/types/kyc-reverification.types'
import { currentReverificationDestination, featureReverificationPath } from '@/utils/kyc-reverification'

export interface ActionFlowResponse {
    token: string | null
    status: string
    message?: string
    applicantId?: string | null
}

interface ActionTokenFetcher {
    (): Promise<{
        data?: ActionFlowResponse
        error?: string
        code?: string
        reverification?: FeatureReverificationConflict
    }>
}

interface UseSumsubActionFlowOptions {
    /** server action that returns { token, status, message? } */
    fetchToken: ActionTokenFetcher
    onSuccess?: () => void
    /** called when the backend says the user should contact support instead */
    onNeedsSupport?: () => void
}

/**
 * Hook for Sumsub verification flows triggered outside the main KYC path.
 * Used for BR limit increase (LATAM KYC level) and reusable for future
 * flows like Rain card application.
 *
 * Handles three backend response states:
 * - completed: documents were found and uploaded server-side, no SDK needed
 * - pending: SDK token returned, user needs to complete verification
 * - needs_support: edge case requiring manual support
 */
export function useSumsubActionFlow({ fetchToken, onSuccess, onNeedsSupport }: UseSumsubActionFlowOptions) {
    const t = useTranslations('kyc')
    const router = useRouter()
    const { userId } = useAuth()
    const owner = useRef(userId)
    owner.current = userId
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
        }
    }, [])
    const [accessToken, setAccessToken] = useState<string | null>(null)
    const [showWrapper, setShowWrapper] = useState(false)
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [isComplete, setIsComplete] = useState(false)

    const fetchTokenRef = useRef(fetchToken)
    fetchTokenRef.current = fetchToken
    const onSuccessRef = useRef(onSuccess)
    onSuccessRef.current = onSuccess
    const onNeedsSupportRef = useRef(onNeedsSupport)
    onNeedsSupportRef.current = onNeedsSupport
    const goToReverification = useCallback(
        (reverification: FeatureReverificationConflict, returnTo: string | null) => {
            setShowWrapper(false)
            setAccessToken(null)
            router.push(featureReverificationPath(reverification.entry, returnTo))
        },
        [router]
    )

    const handleInitiate = useCallback(async () => {
        if (owner.current !== userId) return
        const returnTo = currentReverificationDestination()
        setIsLoading(true)
        setError(null)
        setIsComplete(false)

        try {
            const response = await fetchTokenRef.current()
            if (!mounted.current || owner.current !== userId) return
            if (response.reverification) {
                goToReverification(response.reverification, returnTo)
                return
            }

            const refusalPath = identityStartRefusalPath(response.code)
            if (refusalPath) {
                router.push(refusalPath)
                return
            }
            if (response.error) {
                setError(response.error)
                return
            }

            if (!response.data) {
                setError(t('errorNoResponse'))
                return
            }

            const { status, token, message } = response.data

            if (status === 'completed') {
                // backend found documents and uploaded them — no SDK needed
                setIsComplete(true)
                onSuccessRef.current?.()
                return
            }

            if (status === 'needs_support') {
                // edge case: user needs to contact support — open support modal only
                onNeedsSupportRef.current?.()
                return
            }

            if (token) {
                setAccessToken(token)
                setShowWrapper(true)
            } else {
                setError(message || t('errorStartDocVerification'))
            }
        } catch (e: unknown) {
            if (!mounted.current || owner.current !== userId) return
            const message = e instanceof Error ? e.message : t('unexpectedError')
            setError(message)
        } finally {
            if (mounted.current && owner.current === userId) setIsLoading(false)
        }
    }, [goToReverification, router, t, userId])

    // called when SDK signals verification was submitted
    const handleSdkComplete = useCallback(() => {
        setShowWrapper(false)
        setIsComplete(true)
        onSuccessRef.current?.()
    }, [])

    // called when user manually closes the SDK — reset state and refetch
    // in case they completed a multi-level flow before closing
    const handleClose = useCallback(() => {
        setShowWrapper(false)
        setAccessToken(null)
        setError(null)
        onSuccessRef.current?.()
    }, [])

    // token refresh for the SDK
    const refreshToken = useCallback(async (): Promise<string> => {
        if (owner.current !== userId) return ''
        const returnTo = currentReverificationDestination()
        const response = await fetchTokenRef.current()
        if (!mounted.current || owner.current !== userId) return ''
        if (response.reverification) {
            goToReverification(response.reverification, returnTo)
            return ''
        }

        const refusalPath = identityStartRefusalPath(response.code)
        if (refusalPath) {
            setShowWrapper(false)
            router.push(refusalPath)
            return ''
        }
        if (response.error || !response.data?.token) {
            throw new Error(response.error || 'Failed to refresh token')
        }

        setAccessToken(response.data.token)
        return response.data.token
    }, [goToReverification, router, userId])

    return {
        isLoading,
        error,
        showWrapper,
        accessToken,
        isComplete,
        handleInitiate,
        handleSdkComplete,
        handleClose,
        refreshToken,
    }
}
