'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { SumsubKycWrapper } from '@/components/Kyc/SumsubKycWrapper'
import { KycControlFlowProvider } from '@/features/paperwork-verification/analytics'
import { startKycAction } from '@/app/actions/sumsub'
import { useAuth } from '@/context/authContext'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useLimits } from '@/hooks/useLimits'
import { markSubmitted } from '@/hooks/useSubmissionWindow'
import { getUserPreferences, updateUserPreferences } from '@/utils/general.utils'
import { selectMantecaCapNudge } from '@/utils/capability-gate'
import { currentReverificationDestination, featureReverificationPath } from '@/utils/kyc-reverification'
import { identityStartRefusalPath } from '@/features/paperwork-verification/paperworkVerificationEntry'

/**
 * How long a local submission suppresses the CTA on its own.
 *
 * The backend only flips the hint from `raise` to `wait` when the RFI webhook
 * lands, which is asynchronous and can be lost. Long enough to cover the
 * ordinary webhook, short enough that a lost one re-offers the upload instead
 * of hiding it forever — and short enough that it can never be the reason a
 * genuinely NEW cap block goes unanswered.
 */
const CAP_NUDGE_SUBMITTED_TTL_MS = 10 * 60 * 1000

/**
 * Re-arm cadence for the post-write poller, comfortably under the submission
 * window's 30s so it never lapses. Same device as {@link useWaitingOnProviderModal},
 * and for the same reason: one `markSubmitted()` buys 30 seconds, and this rail
 * is ENABLED so the poller has no other predicate to keep it alive. A GREEN
 * review webhook can land well after that, and when it does there is nothing
 * scheduled to go and fetch the `wait` state it produced.
 *
 * Bounded by the card being mounted — leave the page and the interval clears —
 * and by the backend answering, whichever comes first.
 */
const REARM_INTERVAL_MS = 20_000

/**
 * The Manteca cap-nudge flow: "you hit your monthly limit, verify your income to raise it". It reads the
 * nudge from the Manteca rail, starts the source-of-funds action, and holds the Sumsub SDK (`sdk`, rendered
 * once by the caller where no drawer covers it).
 *
 * Two states, both non-blocking — the rail stays usable under the cap:
 *   - `raise`        — a fresh cap block: description + a CTA that mints a
 *                      source-of-funds token and opens the Sumsub SDK.
 *   - `under-review` — the document is already in. Sumsub accepting it does NOT
 *                      raise the Manteca cap (still a manual support step), so
 *                      this state neither re-asks for the document nor claims
 *                      the limit changed.
 *
 * Deliberately tiny, for the same reason the card's PoA self-heal is: the
 * multi-phase KYC machinery is bank-onboarding shaped and completes on rail
 * semantics this lifecycle never reaches. Here we need only mint → open →
 * arm the poller → let the backend take over.
 */
export function useCapNudge() {
    const tKyc = useTranslations('kyc')
    const router = useRouter()
    const { rails, nextActions } = useCapabilities()
    const { user, fetchUser } = useAuth()
    // only to read them again after a submit: the drawers that show the limits fetch them while open
    const { refetch: refetchLimits } = useLimits({ enabled: false })

    const [token, setToken] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [isStarting, setIsStarting] = useState(false)
    // Two concurrent taps race the backend's create-action idempotency into
    // minting two Sumsub actions — the same guard the card PoA self-heal uses.
    const startingRef = useRef(false)

    const userId = user?.user?.userId
    const owner = useRef(userId)
    owner.current = userId
    const nudge = selectMantecaCapNudge(rails, nextActions)
    const actionKey = nudge?.state === 'raise' ? nudge.actionKey : null

    // Optimistic "we got it", persisted per user rather than held in component
    // state. The webhook that stamps `submittedAt` on the marker is a
    // round-trip away, and a flag that dies with this component let the user
    // navigate away, come back, and be offered the same upload again — which
    // is how a second Sumsub action gets minted for a document already in.
    // localStorage is unreadable during SSR, hence the post-render read.
    const [submittedAt, setSubmittedAt] = useState<number | null>(null)
    useEffect(() => {
        if (!userId) return
        const stored = getUserPreferences(userId)?.capNudgeSubmittedAt
        const parsed = stored ? Date.parse(stored) : NaN
        setSubmittedAt(Number.isNaN(parsed) ? null : parsed)
    }, [userId])

    // Recomputed only on render — and with a lost webhook the backend keeps
    // returning the same `raise` hint, so React Query's structural sharing hands
    // back an identical object and nothing re-renders. Without a timer at the
    // boundary the card stayed in the review state forever and the 20s re-arm
    // kept the 4s user poll alive indefinitely. Schedule the expiry so it
    // actually arrives.
    const [now, setNow] = useState(() => Date.now())
    const expiresAt = submittedAt === null ? null : submittedAt + CAP_NUDGE_SUBMITTED_TTL_MS
    useEffect(() => {
        if (expiresAt === null) return
        const remaining = expiresAt - Date.now()
        if (remaining <= 0) {
            setNow(Date.now())
            return
        }
        const id = setTimeout(() => setNow(Date.now()), remaining)
        return () => clearTimeout(id)
    }, [expiresAt])

    const recentlySubmitted = expiresAt !== null && now < expiresAt
    const showsCta = !!nudge && nudge.state === 'raise' && !recentlySubmitted

    // Once the backend's own state takes over, drop the local flag: the marker
    // it wrote outlives this device, and leaving ours behind would suppress a
    // later, genuinely new cap block.
    useEffect(() => {
        if (!userId || submittedAt === null) return
        if (nudge?.state === 'raise' && recentlySubmitted) return
        updateUserPreferences(userId, { capNudgeSubmittedAt: undefined })
        setSubmittedAt(null)
    }, [userId, submittedAt, nudge?.state, recentlySubmitted])

    // Keep the poller alive for as long as we are still waiting on the webhook.
    // Stops the moment the backend's own state takes over (the hint flips to
    // `wait`), or the local marker ages out, or the user leaves the page.
    useEffect(() => {
        if (!recentlySubmitted || nudge?.state !== 'raise') return
        const id = setInterval(() => markSubmitted(), REARM_INTERVAL_MS)
        return () => clearInterval(id)
    }, [recentlySubmitted, nudge?.state])

    const start = useCallback(
        async (beforeOpen?: () => unknown) => {
            if (!actionKey || startingRef.current) return
            startingRef.current = true
            setIsStarting(true)
            setError(null)
            const returnTo = currentReverificationDestination()
            try {
                const response = await startKycAction(actionKey)
                if (owner.current !== userId) return
                if (response.code === 'feature_reverification_required' && response.entry) {
                    router.push(featureReverificationPath(response.entry, returnTo))
                    return
                }
                const refusalPath = identityStartRefusalPath(response.code)
                if (refusalPath) {
                    router.push(refusalPath)
                    return
                }
                if (response.error || !response.data?.token) {
                    // Inline, not silent: a dead primary CTA on a limits screen reads
                    // as "the raise isn't available to me".
                    setError(response.error ?? tKyc('errorStartDocVerification'))
                    return
                }
                // the caller may first close what would cover the SDK (the verification drawers)
                await beforeOpen?.()
                setToken(response.data.token)
            } finally {
                startingRef.current = false
                setIsStarting(false)
            }
        },
        [actionKey, tKyc, router, userId]
    )

    const refreshToken = useCallback(async (): Promise<string> => {
        if (!actionKey) throw new Error('No cap-nudge action to refresh')
        const returnTo = currentReverificationDestination()
        const response = await startKycAction(actionKey)
        if (owner.current !== userId) throw new Error('Verification session changed')
        if (response.code === 'feature_reverification_required' && response.entry) {
            setToken(null)
            router.push(featureReverificationPath(response.entry, returnTo))
            return ''
        }
        const refusalPath = identityStartRefusalPath(response.code)
        if (refusalPath) {
            setToken(null)
            router.push(refusalPath)
            return ''
        }
        if (!response.data?.token) throw new Error(response.error ?? 'Failed to refresh token')
        return response.data.token
    }, [actionKey, router, userId])

    const onSubmit = useCallback(() => {
        setToken(null)
        // Arm the shared post-write poller BEFORE refetching. This rail is
        // ENABLED, so the auto-refresh predicate's pending-rail arm never fires
        // for it — without the window a single refetch races the webhook, and
        // losing that race leaves the actionable hint sitting in the user cache
        // for its full staleTime with nothing scheduled to correct it.
        markSubmitted()
        if (userId) updateUserPreferences(userId, { capNudgeSubmittedAt: new Date().toISOString() })
        setSubmittedAt(Date.now())
        void fetchUser()
        void refetchLimits()
    }, [userId, fetchUser, refetchLimits])

    const onClose = useCallback(() => {
        setToken(null)
        void fetchUser()
        void refetchLimits()
    }, [fetchUser, refetchLimits])

    const sdk = (
        <KycControlFlowProvider value="kyc_provider_request">
            <SumsubKycWrapper
                visible={token !== null}
                accessToken={token}
                onClose={onClose}
                onComplete={onSubmit}
                onRefreshToken={refreshToken}
            />
        </KycControlFlowProvider>
    )

    // a failed start's message belongs to that visit: the host outlives the drawers
    const clearError = useCallback(() => setError(null), [])

    return { nudge, showsCta, isStarting, error, start, clearError, sdk }
}
