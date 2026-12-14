'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { startFeatureReverification } from '@/app/actions/kyc-reverification'
import type { PaperworkVerificationFeature } from '@/app/actions/types/kyc-paperwork-verification.types'
import type {
    FeatureReverificationEntry,
    FeatureReverificationStatus,
} from '@/app/actions/types/kyc-reverification.types'
import { isFeatureReverificationOutcome, kycRetryDeadline } from '@/utils/kyc-reverification'
import { captureSessionFence } from '@/utils/session-fence'
import {
    allocateReverificationRequestKey,
    clearReverificationStorage,
    REVERIFICATION_RECONCILE_CODES,
    REVERIFICATION_REFUSAL_CODE,
    saveReverificationResume,
    type ReverificationStartResolution,
} from './reverificationStorage'

export function useFeatureReverificationStart({
    owner,
    feature,
    entry,
    storageKey,
    resumeKey,
    fallbackError,
    disabled = false,
    onTrack,
    onStarted,
    onApproved,
    onResolution,
}: {
    owner: string | undefined
    feature: PaperworkVerificationFeature
    entry: FeatureReverificationEntry | null | undefined
    storageKey: string
    resumeKey: string
    fallbackError: string
    disabled?: boolean
    onTrack: (control: 'start' | 'retry') => void
    onStarted: (started: {
        entry: FeatureReverificationEntry
        status: FeatureReverificationStatus
        canReturn: boolean
    }) => void
    onApproved: (canReturn: boolean, targetProvider: FeatureReverificationEntry['targetProvider']) => void
    onResolution: (resolution: ReverificationStartResolution, errorMessage: string | null) => void
}) {
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [retryAt, setRetryAt] = useState(0)
    const scope = useRef<AbortController | null>(null)
    const requestKey = useRef<string | null>(null)
    const pending = useRef(false)

    useLayoutEffect(() => {
        const controller = new AbortController()
        scope.current = controller
        return () => controller.abort()
    }, [])

    useEffect(() => {
        if (!retryAt) return
        let timer: ReturnType<typeof setTimeout>
        const wait = () => {
            const remaining = retryAt - Date.now()
            if (remaining <= 0) setRetryAt(0)
            else timer = setTimeout(wait, Math.min(remaining, 2_147_483_647))
        }
        wait()
        return () => clearTimeout(timer)
    }, [retryAt])

    const clearRequestKey = useCallback(() => {
        requestKey.current = null
        clearReverificationStorage(storageKey)
    }, [storageKey])

    // explicit-tap only: never call from mount effects
    const start = async () => {
        const signal = scope.current?.signal
        if (!owner || !signal || signal.aborted || pending.current || !entry || disabled || Date.now() < retryAt) return
        const fence = captureSessionFence(owner, () => !signal.aborted)
        const current = fence.current
        onTrack(error ? 'retry' : 'start')
        pending.current = true
        setBusy(true)
        setError(null)
        try {
            if (fence.ready) await fence.ready
            if (!current()) return
            requestKey.current ??= allocateReverificationRequestKey(storageKey)
            const result = await startFeatureReverification(feature, requestKey.current, current)
            if (!current()) return
            if ('entry' in result) {
                const canReturn =
                    result.entry.feature === feature && result.entry.targetProvider === entry.targetProvider
                if (isFeatureReverificationOutcome(result.status)) {
                    requestKey.current = null
                    clearReverificationStorage(storageKey)
                    clearReverificationStorage(resumeKey)
                    if (result.status === 'APPROVED') {
                        onApproved(canReturn, result.entry.targetProvider)
                    } else {
                        onResolution('refused', null)
                    }
                    return
                }
                if (result.entry.prepared !== false) {
                    saveReverificationResume(resumeKey, result.entry, canReturn)
                    requestKey.current = null
                    clearReverificationStorage(storageKey)
                }
                onStarted({ entry: result.entry, status: result.status, canReturn })
            } else {
                const { status, code } = result
                if (status && status >= 400 && status < 500 && ![408, 425, 429].includes(status)) {
                    requestKey.current = null
                    clearReverificationStorage(storageKey)
                    clearReverificationStorage(resumeKey)
                    const message = result.error || null
                    setError(message)
                    if (status === 403 && code === 'residence_not_supported') {
                        onResolution('residence-not-supported', message)
                    } else if (
                        code === REVERIFICATION_REFUSAL_CODE ||
                        (code === 'reverification_finished' && result.outcome && result.outcome !== 'APPROVED')
                    ) {
                        onResolution('refused', message)
                    } else if (code && REVERIFICATION_RECONCILE_CODES.includes(code)) {
                        onResolution('reconcile', message)
                    } else {
                        onResolution('blocked', message)
                    }
                } else {
                    setError(result.error || fallbackError)
                    if (status === 503) setRetryAt(kycRetryDeadline(result.retryAfter))
                }
            }
        } catch {
            if (current()) setError(fallbackError)
        } finally {
            pending.current = false
            if (!signal.aborted) setBusy(false)
        }
    }

    return {
        start,
        busy,
        error,
        retryAt,
        clearRequestKey,
        setError,
        signal: () => scope.current?.signal,
    }
}
