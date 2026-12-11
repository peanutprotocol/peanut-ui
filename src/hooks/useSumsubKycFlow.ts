import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { getKycDocumentStatus } from '@/app/actions/kyc-workflow'
import {
    initiateSelfHealResubmission,
    startKycAction,
    isTerminalActionCode,
    type SumsubActionErrorCode,
} from '@/app/actions/sumsub'
import { getBridgeTosLink } from '@/app/actions/users'
import type { FeatureReverificationEntry } from '@/app/actions/types/kyc-reverification.types'
import { type SumsubKycStatus } from '@/app/actions/types/sumsub.types'
import { type IframeCloseSource } from '@/components/Global/IframeWrapper'
import type { KycCompletionNotice } from '@/components/Kyc/KycVerificationInProgressModal'
import type { SumsubSubmissionSource } from '@/components/Kyc/sumsubSdk.types'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { REASON_CODE_KEYS, reasonCodeKey } from '@/constants/capability-reason-labels.consts'
import { RESIDENCE_ADDRESS_ACTION_KEY } from '@/constants/kyc.consts'
import { useAuth } from '@/context/authContext'
import {
    identityStartRefusalPath,
    paperworkVerificationRestartPath,
} from '@/features/paperwork-verification/paperworkVerificationEntry'
import { verifySourceProperty } from '@/features/paperwork-verification/verifySource'
import { pixFlowPath } from '@/features/pix/pixRoute.utils'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { markSubmitted } from '@/hooks/useSubmissionWindow'
import {
    applySubmittedProviderActions,
    getSubmittedProviderActionKeys,
    markProviderActionSubmitted,
    providerResubmitMarker,
    useSubmittedProviderActionKeys,
} from '@/hooks/useSubmittedProviderActions'
import { useWebSocket } from '@/hooks/useWebSocket'
import { type KycModalPhase, type IUserProfile } from '@/interfaces/interfaces'
import { API_ERROR_CODES } from '@/services/api-error'
import { readInformationRequests, withInformationRequests } from '@/services/information-requests'
import type { UserCapabilities } from '@/types/capabilities'
import {
    type CapabilityActionScope,
    deriveCapabilityPhaseSignals,
    resolveBridgeTosClose,
} from '@/utils/kyc-phase-signals'
import { currentReverificationDestination, featureReverificationPath } from '@/utils/kyc-reverification'

interface UseSumsubKycFlowOptions {
    onKycSuccess?: () => void
    /**
     * Fired when Sumsub reports approval / action completion, BEFORE post-approval
     * ToS / rail-preparing steps (used for funnel tracking such as eea_uplift_completed).
     */
    onKycApproved?: () => void
    onManualClose?: () => void
    /**
     * Called when an action reviewed independently of identity (such as
     * `sumsub:address_of_residence`) is submitted in the SDK.
     */
    onActionSubmitted?: (key: string) => void
}

const PREPARING_TIMEOUT_MS = 30_000
const KYC_POLL_SCHEDULE: ReadonlyArray<{ untilMs: number; delayMs: number }> = [
    { untilMs: 60_000, delayMs: 5_000 },
    { untilMs: 120_000, delayMs: 10_000 },
    { untilMs: 180_000, delayMs: 20_000 },
]
const KYC_POLL_MAX_DELAY_MS = 60_000

/** `code` from a sumsub action's canned English fallback -> kyc.* catalog key. */
const ACTION_ERROR_KEYS = {
    initiate_failed: 'errorInitiateFailed',
    restart_failed: 'errorRestartFailed',
    resubmit_failed: 'errorResubmitFailed',
    resubmit_unavailable: 'errorResubmitUnavailable',
    start_action_failed: 'errorStartActionFailed',
    supplement_not_required: 'errorStartActionFailed',
    invalid_response: 'errorInvalidResponse',
    unexpected: 'unexpectedError',
} as const satisfies Partial<Record<SumsubActionErrorCode, string>>

const getKycPollDelayMs = (elapsedMs: number): number => {
    for (const { untilMs, delayMs } of KYC_POLL_SCHEDULE) {
        if (elapsedMs < untilMs) return delayMs
    }
    return KYC_POLL_MAX_DELAY_MS
}

function actionScopeForKey(key: string, capabilities?: UserCapabilities): CapabilityActionScope | undefined {
    if (key === 'supplement:rain' || key.startsWith('sumsub:rain')) return 'card'
    if (
        key === 'supplement:manteca' ||
        key.includes('pep_documentation') ||
        key.includes('fep_documentation') ||
        key.startsWith('manteca')
    ) {
        return 'local'
    }
    if (key === 'supplement:bridge' || key.startsWith('bridge')) return 'bank'

    const features = capabilities?.features
    if (features) {
        if (features.card?.action === key) return 'card'
        if (
            features.local?.action === key ||
            Object.values(features.local?.accounts ?? {}).some((account) => account.action === key)
        ) {
            return 'local'
        }
        if (
            features.bank?.action === key ||
            Object.values(features.bank?.accounts ?? {}).some((account) => account.action === key)
        ) {
            return 'bank'
        }
    }

    const descriptor = capabilities?.nextActions?.find((action) => action.key === key)
    if (descriptor?.feature === 'card' || descriptor?.purpose === 'rain-card') return 'card'
    if (
        descriptor?.feature === 'local' ||
        descriptor?.purpose?.includes('manteca') ||
        descriptor?.purpose?.includes('local')
    ) {
        return 'local'
    }
    if (descriptor?.feature === 'bank' || descriptor?.purpose?.includes('bridge')) return 'bank'
    return undefined
}

function projectCapabilitiesForSubmittedActions(
    raw: UserCapabilities | undefined,
    submittedKeys: ReadonlySet<string>
): UserCapabilities | undefined {
    if (!raw?.features || submittedKeys.size === 0) return raw
    const requests = readInformationRequests(raw)
    const withRequests = requests.length ? withInformationRequests(raw.features, requests) : raw.features
    const projected = applySubmittedProviderActions(withRequests, raw.nextActions, submittedKeys)
    return projected === raw.features ? raw : { ...raw, features: projected }
}

/**
 * Active Sumsub verification hook for post-approval RFIs, supplements, and self-heal
 * document resubmissions (`startKycAction` and `initiateSelfHealResubmission`), plus
 * post-submission capability phase tracking (verifying -> preparing -> bridge_tos ->
 * supplement -> complete).
 *
 * New identity starts and identity restarts route to `/verify` and `/verify?step=id&restart=1`.
 */
export const useSumsubKycFlow = ({
    onKycSuccess,
    onKycApproved,
    onManualClose,
    onActionSubmitted,
}: UseSumsubKycFlowOptions = {}) => {
    const { user, fetchUser } = useAuth()
    const userId = user?.user?.userId
    const actionOwnerRef = useRef(userId)
    actionOwnerRef.current = userId
    const acquisitionSource = user?.invitedBy ? 'referred' : 'organic'
    const sdkSubmittedRef = useRef(false)
    const addressGeneration = useRef(0)
    const addressPendingRef = useRef(false)

    useEffect(() => {
        return () => {
            addressGeneration.current += 1
        }
    }, [userId])

    const router = useRouter()
    const t = useTranslations('kyc')
    const tIdentity = useTranslations('identity')
    const { isTerminalFailure } = useIdentityVerification()
    const [showVerificationReview, setShowVerificationReview] = useState(false)
    const blockIfFinal = useCallback(() => {
        if (!isTerminalFailure) return false
        setShowVerificationReview(true)
        return true
    }, [isTerminalFailure])
    const dismissVerificationReview = useCallback(() => setShowVerificationReview(false), [])

    const [accessToken, setAccessToken] = useState<string | null>(null)
    const [showWrapper, setShowWrapper] = useState(false)
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [isTerminalError, setIsTerminalError] = useState(false)
    const [isVerificationProgressModalOpen, setIsVerificationProgressModalOpen] = useState(false)
    const [liveKycStatus, setLiveKycStatus] = useState<SumsubKycStatus | undefined>(undefined)
    const [isActionFlow, setIsActionFlow] = useState(false)
    const [isProviderRequest, setIsProviderRequest] = useState(false)
    const [actionScope, setActionScope] = useState<CapabilityActionScope | undefined>(undefined)

    // multi-phase modal state
    const [modalPhase, setModalPhase] = useState<KycModalPhase>('verifying')
    const [forceShowModal, setForceShowModal] = useState(false)
    const [preparingTimedOut, setPreparingTimedOut] = useState(false)
    const [preparingElapsed, setPreparingElapsed] = useState(0)
    const [completionNotice, setCompletionNotice] = useState<KycCompletionNotice | null>(null)
    const completionNoticeRef = useRef<KycCompletionNotice | null>(null)
    const finishedRef = useRef(false)
    const flowGenerationRef = useRef(0)
    const preparingTimerRef = useRef<NodeJS.Timeout | null>(null)
    const preparingElapsedIntervalRef = useRef<NodeJS.Timeout | null>(null)
    const isRealtimeFlowRef = useRef(false)
    const reportedRejectionRef = useRef<string | null>(null)
    const submittedSupplementsRef = useRef(new Set<string>())
    const [pendingSupplement, setPendingSupplement] = useState<string | null>(null)

    // bridge ToS state
    const [tosLink, setTosLink] = useState<string | null>(null)
    const [showTosIframe, setShowTosIframe] = useState(false)
    const [tosError, setTosError] = useState<string | null>(null)
    const [isLoadingTos, setIsLoadingTos] = useState(false)
    const confirmedTosGeneration = useRef<number | null>(null)

    const prevStatusRef = useRef(liveKycStatus)
    const showWrapperRef = useRef(showWrapper)
    showWrapperRef.current = showWrapper
    const userInitiatedRef = useRef(false)
    const selfHealProviderRef = useRef<'BRIDGE' | 'MANTECA' | null>(null)
    const selfHealRequirementKeyRef = useRef<string | undefined>(undefined)
    const isSelfHealFlowRef = useRef(false)
    const actionKeyRef = useRef<string | null>(null)
    // Exact capability action key (or provider resubmit marker) for optimistic
    // post-SDK-submit "Under review" projection across both start-action and self-heal.
    const submittedActionKeyRef = useRef<string | null>(null)
    const actionScopeRef = useRef<CapabilityActionScope | undefined>(undefined)
    const isActionFlowRef = useRef(false)
    isActionFlowRef.current = isActionFlow

    const { capabilities } = useCapabilities()
    const submittedActionKeys = useSubmittedProviderActionKeys(userId)
    const projectedCapabilities = useMemo(
        () => projectCapabilitiesForSubmittedActions(capabilities, submittedActionKeys),
        [capabilities, submittedActionKeys]
    )
    const {
        allSettled,
        needsTos,
        allBlocked,
        supplementKey,
        supplementInReview,
        completionNotice: nextNotice,
    } = useMemo(
        () => deriveCapabilityPhaseSignals(projectedCapabilities, undefined, undefined, actionScope),
        [projectedCapabilities, actionScope]
    )

    const clearPreparingTimer = useCallback(() => {
        if (preparingTimerRef.current) {
            clearTimeout(preparingTimerRef.current)
            preparingTimerRef.current = null
        }
        if (preparingElapsedIntervalRef.current) {
            clearInterval(preparingElapsedIntervalRef.current)
            preparingElapsedIntervalRef.current = null
        }
    }, [])

    const closeVerificationProgressModal = useCallback(() => {
        setIsVerificationProgressModalOpen(false)
        setIsProviderRequest(false)
    }, [])

    const clearActionScope = useCallback(() => {
        actionScopeRef.current = undefined
        setActionScope(undefined)
    }, [])

    const finishFlow = useCallback(
        (notify: boolean) => {
            if (finishedRef.current) return
            finishedRef.current = true
            flowGenerationRef.current += 1
            posthog.capture(ANALYTICS_EVENTS.KYC_APPROVED, {
                acquisition_source: acquisitionSource,
                ...verifySourceProperty(),
            })
            isRealtimeFlowRef.current = false
            isSelfHealFlowRef.current = false
            clearActionScope()
            setForceShowModal(false)
            setModalPhase('verifying')
            setPreparingTimedOut(false)
            setTosLink(null)
            setShowTosIframe(false)
            setTosError(null)
            setIsLoadingTos(false)
            clearPreparingTimer()
            closeVerificationProgressModal()
            if (!notify) return
            if (completionNoticeRef.current) onManualClose?.()
            else onKycSuccess?.()
        },
        [
            onKycSuccess,
            onManualClose,
            clearPreparingTimer,
            closeVerificationProgressModal,
            clearActionScope,
            acquisitionSource,
        ]
    )
    const completeFlow = useCallback(() => finishFlow(true), [finishFlow])

    const showCompletionNotice = useCallback(
        (notice: KycCompletionNotice) => {
            if (finishedRef.current) return
            completionNoticeRef.current = notice
            setCompletionNotice(notice)
            clearPreparingTimer()
            setPreparingTimedOut(false)
            setShowTosIframe(false)
            setModalPhase('complete')
            setForceShowModal(true)
        },
        [clearPreparingTimer]
    )

    const askForSupplement = useCallback((key: string) => {
        setPendingSupplement(key)
        setModalPhase('supplement')
        setForceShowModal(true)
    }, [])

    const handleSumsubApproved = useCallback(async () => {
        if (finishedRef.current || completionNoticeRef.current) return
        const generation = flowGenerationRef.current
        const isSelfHeal = isSelfHealFlowRef.current
        markSubmitted()
        onKycApproved?.()

        if (isRealtimeFlowRef.current && !isSelfHeal) {
            setModalPhase('preparing')
            setForceShowModal(true)
        }

        let updatedUser: IUserProfile | null
        try {
            updatedUser = await fetchUser()
        } catch {
            if (generation !== flowGenerationRef.current) return
            if (isSelfHeal) return
            setModalPhase('preparing')
            setForceShowModal(true)
            setPreparingTimedOut(true)
            return
        }
        if (generation !== flowGenerationRef.current || completionNoticeRef.current) return

        if (!updatedUser?.capabilities) {
            if (isSelfHeal) return
            clearPreparingTimer()
            completeFlow()
            return
        }

        const freshCapabilities = projectCapabilitiesForSubmittedActions(
            updatedUser.capabilities,
            getSubmittedProviderActionKeys(actionOwnerRef.current)
        )
        const {
            needsTos: freshNeedsTos,
            anyPending,
            notOpened,
            allBlocked: freshAllBlocked,
            allSettled: freshAllSettled,
            supplementKey: freshSupplementKey,
            supplementInReview: freshSupplementInReview,
            completionNotice: freshNotice,
        } = deriveCapabilityPhaseSignals(freshCapabilities, undefined, undefined, actionScopeRef.current)

        if (freshNeedsTos) {
            setModalPhase('bridge_tos')
            setForceShowModal(true)
            clearPreparingTimer()
            return
        }

        if (freshNotice) {
            showCompletionNotice(freshNotice)
            return
        }

        if (freshSupplementKey) {
            clearPreparingTimer()
            if (submittedSupplementsRef.current.has(freshSupplementKey)) completeFlow()
            else askForSupplement(freshSupplementKey)
            return
        }

        if (freshSupplementInReview) {
            clearPreparingTimer()
            completeFlow()
            return
        }

        if (freshAllBlocked) {
            clearPreparingTimer()
            setForceShowModal(false)
            setModalPhase('verifying')
            closeVerificationProgressModal()
            return
        }

        // First-time card applicants complete `supplement:rain` while `report.card.state` is still `'ready'`
        // or optimistically `'setting_up'` until `applyForCard` submits to Rain.
        if (
            actionScopeRef.current === 'card' &&
            submittedSupplementsRef.current.size > 0 &&
            (notOpened || !anyPending)
        ) {
            clearPreparingTimer()
            completeFlow()
            return
        }

        if (anyPending || (notOpened && isRealtimeFlowRef.current)) {
            if (isSelfHeal) return
            setModalPhase('preparing')
            setForceShowModal(true)
            return
        }

        if (freshAllSettled) {
            completeFlow()
        } else if (!isSelfHeal) {
            setModalPhase('preparing')
            setForceShowModal(true)
        }
    }, [
        fetchUser,
        clearPreparingTimer,
        completeFlow,
        askForSupplement,
        onKycApproved,
        showCompletionNotice,
        closeVerificationProgressModal,
    ])

    const openReverification = useCallback(
        (entry: FeatureReverificationEntry, returnTo: string | null) => {
            userInitiatedRef.current = false
            submittedActionKeyRef.current = null
            isSelfHealFlowRef.current = false
            clearActionScope()
            setShowWrapper(false)
            setIsActionFlow(false)
            setIsVerificationProgressModalOpen(false)
            router.push(featureReverificationPath(entry, returnTo))
        },
        [router, clearActionScope]
    )

    const followPixRoute = useCallback(async () => {
        const latest = await Promise.resolve(fetchUser()).catch(() => null)
        router.push(pixFlowPath(latest?.capabilities?.routes))
    }, [fetchUser, router])

    const actionErrorMessage = useCallback(
        (result: { error?: string; code?: SumsubActionErrorCode }): string | null => {
            const reasonKey = reasonCodeKey(result.code)
            if (reasonKey) return tIdentity(reasonKey)
            return (
                (result.code && result.code in ACTION_ERROR_KEYS
                    ? t(ACTION_ERROR_KEYS[result.code as keyof typeof ACTION_ERROR_KEYS])
                    : result.error) ?? null
            )
        },
        [t, tIdentity]
    )

    useEffect(() => {
        if (addressPendingRef.current || actionKeyRef.current === RESIDENCE_ADDRESS_ACTION_KEY) {
            addressPendingRef.current = false
            setShowWrapper(false)
            setIsLoading(false)
            setAccessToken(null)
        }
    }, [userId])

    // listen for sumsub kyc status updates via websocket
    useWebSocket({
        username: user?.user.username ?? undefined,
        autoConnect: true,
        onSumsubKycStatusUpdate: (newStatus) => {
            setLiveKycStatus(newStatus as SumsubKycStatus)
        },
    })

    // react to status transitions
    useEffect(() => {
        const prevStatus = prevStatusRef.current
        prevStatusRef.current = liveKycStatus

        if (prevStatus !== 'APPROVED' && liveKycStatus === 'APPROVED') {
            if (showWrapperRef.current) {
                setShowWrapper(false)
                setIsVerificationProgressModalOpen(true)
                userInitiatedRef.current = true
            }
            if (userInitiatedRef.current) {
                void handleSumsubApproved()
            }
        } else if (
            liveKycStatus &&
            liveKycStatus !== prevStatus &&
            liveKycStatus !== 'APPROVED' &&
            liveKycStatus !== 'PENDING' &&
            liveKycStatus !== 'IN_REVIEW' &&
            liveKycStatus !== 'REVERIFYING'
        ) {
            setIsVerificationProgressModalOpen(false)
        }
    }, [liveKycStatus, handleSumsubApproved])

    // read-only polling fallback for missed websocket events while progress modal is open
    useEffect(() => {
        if (!isVerificationProgressModalOpen) return

        const startedAt = Date.now()
        let timeoutId: ReturnType<typeof setTimeout>
        let cancelled = false

        const pollStatus = async () => {
            try {
                const status = await getKycDocumentStatus()
                if (!cancelled && status) setLiveKycStatus(status)
            } catch {
                // silent — polling is a best-effort fallback
            }
        }

        const scheduleNext = () => {
            const elapsed = Date.now() - startedAt
            timeoutId = setTimeout(async () => {
                await pollStatus()
                if (cancelled) return
                scheduleNext()
            }, getKycPollDelayMs(elapsed))
        }

        scheduleNext()
        return () => {
            cancelled = true
            clearTimeout(timeoutId)
        }
    }, [isVerificationProgressModalOpen])

    // track attempt IDs so submission analytics fire at most once per SDK opening
    const [submissionAttempt, setSubmissionAttempt] = useState(0)
    const reportedAttemptsRef = useRef(new Set<number>())
    const [attemptWrapperOpen, setAttemptWrapperOpen] = useState(showWrapper)
    if (showWrapper !== attemptWrapperOpen) {
        setAttemptWrapperOpen(showWrapper)
        if (showWrapper) {
            flowGenerationRef.current += 1
            finishedRef.current = false
            completionNoticeRef.current = null
            setCompletionNotice(null)
            setSubmissionAttempt((id) => id + 1)
        }
    }

    // refresh user store when kyc status transitions to a non-success state
    const prevCapturedStatusRef = useRef<SumsubKycStatus | undefined>(undefined)
    useEffect(() => {
        const prevStatus = prevCapturedStatusRef.current
        prevCapturedStatusRef.current = liveKycStatus
        if (liveKycStatus === prevStatus) return
        if (liveKycStatus === 'ACTION_REQUIRED' || liveKycStatus === 'REJECTED') {
            if (reportedRejectionRef.current === liveKycStatus) return
            reportedRejectionRef.current = liveKycStatus
            posthog.capture(ANALYTICS_EVENTS.KYC_REJECTED, {
                status: liveKycStatus,
            })
            void fetchUser()
        }
    }, [liveKycStatus, fetchUser])

    const captureSubmission = useCallback(
        (source: SumsubSubmissionSource | 'sdk_complete') => {
            if (reportedAttemptsRef.current.has(submissionAttempt)) return
            reportedAttemptsRef.current.add(submissionAttempt)
            posthog.capture(ANALYTICS_EVENTS.KYC_SUBMITTED, {
                submit_source: source,
                ...verifySourceProperty(),
            })
        },
        [submissionAttempt]
    )

    const handleSdkSubmitted = useCallback(
        (source: SumsubSubmissionSource = 'sdk_submitted') => {
            sdkSubmittedRef.current = true
            reportedRejectionRef.current = null
            const submittedActionKey = submittedActionKeyRef.current ?? actionKeyRef.current
            if (submittedActionKey) {
                markProviderActionSubmitted(actionOwnerRef.current, submittedActionKey)
                markSubmitted()
            }
            if (actionKeyRef.current === RESIDENCE_ADDRESS_ACTION_KEY) return
            captureSubmission(source)
        },
        [captureSubmission]
    )

    const handleSdkComplete = useCallback(() => {
        sdkSubmittedRef.current = true
        showWrapperRef.current = false
        reportedRejectionRef.current = null
        const completedAction = actionKeyRef.current
        const submittedActionKey = submittedActionKeyRef.current ?? completedAction
        const wasActionFlow = isActionFlowRef.current
        if (submittedActionKey) {
            markProviderActionSubmitted(actionOwnerRef.current, submittedActionKey)
            markSubmitted()
        }
        selfHealProviderRef.current = null
        selfHealRequirementKeyRef.current = undefined
        actionKeyRef.current = null
        submittedActionKeyRef.current = null

        // The address step is reviewed apart from the identity (TASK-24662): there
        // is no approval to wait on here, and the screen that offered it says
        // when Sumsub has checked it.
        if (completedAction === RESIDENCE_ADDRESS_ACTION_KEY) {
            userInitiatedRef.current = false
            isSelfHealFlowRef.current = false
            clearActionScope()
            setShowWrapper(false)
            setIsActionFlow(false)
            markSubmitted()
            onActionSubmitted?.(RESIDENCE_ADDRESS_ACTION_KEY)
            return
        }

        captureSubmission('sdk_complete')
        isRealtimeFlowRef.current = true
        if (completedAction?.startsWith('supplement:')) submittedSupplementsRef.current.add(completedAction)

        userInitiatedRef.current = true
        if (liveKycStatus === 'ACTION_REQUIRED') prevStatusRef.current = 'ACTION_REQUIRED'
        setShowWrapper(false)
        setIsActionFlow(false)
        setIsVerificationProgressModalOpen(true)

        if (wasActionFlow) {
            void handleSumsubApproved()
        }
    }, [captureSubmission, liveKycStatus, onActionSubmitted, handleSumsubApproved, clearActionScope])

    const handleClose = useCallback(() => {
        addressGeneration.current += 1
        showWrapperRef.current = false
        if (!sdkSubmittedRef.current) {
            userInitiatedRef.current = false
            submittedActionKeyRef.current = null
            isSelfHealFlowRef.current = false
            clearActionScope()
        }
        setShowWrapper(false)
        setIsActionFlow(false)
        onManualClose?.()
    }, [onManualClose, clearActionScope])

    const refreshAddressGeneration = addressGeneration.current
    const refreshIsAddressAction = actionKeyRef.current === RESIDENCE_ADDRESS_ACTION_KEY
    const refreshToken = useCallback(async (): Promise<string> => {
        const owner = actionOwnerRef.current
        const returnTo = currentReverificationDestination()
        const staleAddress = () =>
            (refreshIsAddressAction || actionKeyRef.current === RESIDENCE_ADDRESS_ACTION_KEY) &&
            (actionOwnerRef.current !== userId || addressGeneration.current !== refreshAddressGeneration)
        if (staleAddress()) throw new Error('Address verification session changed')

        if (actionKeyRef.current) {
            const response = await startKycAction(actionKeyRef.current)
            if (staleAddress()) throw new Error('Address verification session changed')
            if (owner !== actionOwnerRef.current) throw new Error('Verification session changed')
            if (response.code === 'feature_reverification_required' && response.entry) {
                openReverification(response.entry, returnTo)
                throw new Error(response.error || 'Re-verification required')
            }
            const refusalPath = identityStartRefusalPath(response.code)
            if (refusalPath) {
                userInitiatedRef.current = false
                submittedActionKeyRef.current = null
                isSelfHealFlowRef.current = false
                clearActionScope()
                setShowWrapper(false)
                setIsActionFlow(false)
                setIsVerificationProgressModalOpen(false)
                router.push(refusalPath)
                return ''
            }
            if (response.error || !response.data?.token) {
                throw new Error(response.error || 'Failed to refresh action token')
            }
            setAccessToken(response.data.token)
            return response.data.token
        }

        if (selfHealProviderRef.current) {
            const response = await initiateSelfHealResubmission(
                selfHealProviderRef.current,
                selfHealRequirementKeyRef.current
            )
            if (response.error || !response.data?.token) {
                throw new Error(response.error || 'Failed to refresh self-heal token')
            }
            setAccessToken(response.data.token)
            return response.data.token
        }

        throw new Error('No active verification session')
    }, [userId, refreshAddressGeneration, refreshIsAddressAction, openReverification, router, clearActionScope])

    // Every identity restart routes cleanly to IdentityRestartFlow on /verify?step=id&restart=1.
    const handleRestartIdentity = useCallback(async (): Promise<boolean> => {
        setIsProviderRequest(false)
        userInitiatedRef.current = false
        submittedActionKeyRef.current = null
        isSelfHealFlowRef.current = false
        clearActionScope()
        setShowWrapper(false)
        setIsVerificationProgressModalOpen(false)
        router.push(paperworkVerificationRestartPath())
        return false
    }, [router, clearActionScope])

    const handleSelfHealResubmit = useCallback(
        async (
            provider: 'BRIDGE' | 'MANTECA',
            requirementKey?: string,
            actionKey?: string | null
        ): Promise<boolean> => {
            setIsLoading(true)
            setError(null)
            setIsTerminalError(false)
            prevStatusRef.current = undefined
            setLiveKycStatus(undefined)
            userInitiatedRef.current = true
            selfHealProviderRef.current = provider
            selfHealRequirementKeyRef.current = requirementKey
            isSelfHealFlowRef.current = true
            actionKeyRef.current = null
            submittedActionKeyRef.current = actionKey || providerResubmitMarker(provider)
            const scope: CapabilityActionScope = provider === 'MANTECA' ? 'local' : 'bank'
            actionScopeRef.current = scope
            setActionScope(scope)
            setIsActionFlow(false)
            setIsProviderRequest(true)

            try {
                const response = await initiateSelfHealResubmission(provider, requirementKey)

                if (response.fallback === 'restart-identity') {
                    userInitiatedRef.current = false
                    selfHealProviderRef.current = null
                    selfHealRequirementKeyRef.current = undefined
                    submittedActionKeyRef.current = null
                    isSelfHealFlowRef.current = false
                    return await handleRestartIdentity()
                }

                if (response.error) {
                    userInitiatedRef.current = false
                    selfHealProviderRef.current = null
                    selfHealRequirementKeyRef.current = undefined
                    actionKeyRef.current = null
                    submittedActionKeyRef.current = null
                    isSelfHealFlowRef.current = false
                    clearActionScope()
                    if (isTerminalActionCode(response.code)) setIsTerminalError(true)
                    setError(actionErrorMessage(response))
                    return false
                }

                if (response.data?.token) {
                    setAccessToken(response.data.token)
                    sdkSubmittedRef.current = false
                    setShowWrapper(true)
                    return true
                } else {
                    userInitiatedRef.current = false
                    selfHealProviderRef.current = null
                    selfHealRequirementKeyRef.current = undefined
                    actionKeyRef.current = null
                    submittedActionKeyRef.current = null
                    isSelfHealFlowRef.current = false
                    clearActionScope()
                    setError(t('errorResubmitFailed'))
                    return false
                }
            } catch (e: unknown) {
                userInitiatedRef.current = false
                selfHealProviderRef.current = null
                selfHealRequirementKeyRef.current = undefined
                actionKeyRef.current = null
                submittedActionKeyRef.current = null
                isSelfHealFlowRef.current = false
                clearActionScope()
                const message = e instanceof Error ? e.message : t('unexpectedError')
                setError(message)
                return false
            } finally {
                setIsLoading(false)
            }
        },
        [t, actionErrorMessage, handleRestartIdentity, clearActionScope]
    )

    const handleStartAction = useCallback(
        async (key: string, scopeOverride?: CapabilityActionScope): Promise<boolean> => {
            const owner = userId
            const returnTo = currentReverificationDestination()
            if (key === RESIDENCE_ADDRESS_ACTION_KEY && actionOwnerRef.current !== owner) return false
            const generation = ++addressGeneration.current
            addressPendingRef.current = key === RESIDENCE_ADDRESS_ACTION_KEY
            const staleAddress = () =>
                key === RESIDENCE_ADDRESS_ACTION_KEY &&
                (actionOwnerRef.current !== owner || addressGeneration.current !== generation)
            if (staleAddress()) return false
            const resolvedScope = actionScopeForKey(key, capabilities) ?? scopeOverride
            actionScopeRef.current = resolvedScope
            setActionScope(resolvedScope)
            setIsTerminalError(false)
            setIsVerificationProgressModalOpen(false)
            setShowWrapper(false)
            setIsLoading(true)
            setError(null)
            userInitiatedRef.current = true
            selfHealProviderRef.current = null
            selfHealRequirementKeyRef.current = undefined
            isSelfHealFlowRef.current = false
            actionKeyRef.current = null
            submittedActionKeyRef.current = null
            setIsProviderRequest(true)

            try {
                let response = await startKycAction(key)
                if (owner !== actionOwnerRef.current || staleAddress()) return false
                if (response.data?.completed) {
                    response = await startKycAction(key)
                    if (owner !== actionOwnerRef.current || staleAddress()) return false
                    if (
                        !response.fallback &&
                        (response.data?.completed ||
                            response.code === 'supplement_not_required' ||
                            response.code === 'supplement_changed')
                    ) {
                        userInitiatedRef.current = false
                        completeFlow()
                        return false
                    }
                }
                if (response.code === 'feature_reverification_required' && response.entry) {
                    openReverification(response.entry, returnTo)
                    return false
                }
                const refusalPath = identityStartRefusalPath(response.code)
                if (refusalPath) {
                    userInitiatedRef.current = false
                    clearActionScope()
                    setShowWrapper(false)
                    setIsActionFlow(false)
                    setIsVerificationProgressModalOpen(false)
                    router.push(refusalPath)
                    return false
                }
                if (response.fallback) {
                    userInitiatedRef.current = false
                    clearActionScope()
                    if (response.fallback === 'restart-identity') return await handleRestartIdentity()
                    if (response.fallback === 'contact-support') {
                        setIsTerminalError(true)
                        setError(
                            tIdentity(reasonCodeKey(response.reason) ?? REASON_CODE_KEYS.requirements_uncollectable)
                        )
                    }
                    return false
                }
                if (response.code === API_ERROR_CODES.PIX_PROVIDER_MOVED) {
                    userInitiatedRef.current = false
                    clearActionScope()
                    await followPixRoute()
                    return false
                }
                if (response.error || !response.data?.token) {
                    userInitiatedRef.current = false
                    clearActionScope()
                    if (isTerminalActionCode(response.code)) setIsTerminalError(true)
                    setError(response.error ? actionErrorMessage(response) : t('errorStartActionFailed'))
                    return false
                }
                actionKeyRef.current = key
                submittedActionKeyRef.current = key
                setAccessToken(response.data.token)
                setIsActionFlow(true)
                sdkSubmittedRef.current = false
                setShowWrapper(true)
                return true
            } catch (e: unknown) {
                if (staleAddress()) return false
                userInitiatedRef.current = false
                clearActionScope()
                const message = e instanceof Error ? e.message : t('unexpectedError')
                setError(message)
                return false
            } finally {
                if (!staleAddress()) {
                    addressPendingRef.current = false
                    setIsLoading(false)
                }
            }
        },
        [
            userId,
            capabilities,
            t,
            tIdentity,
            followPixRoute,
            actionErrorMessage,
            completeFlow,
            handleRestartIdentity,
            openReverification,
            router,
            clearActionScope,
        ]
    )

    const handleFixableRejection = useCallback(
        (rejection: { provider: 'BRIDGE' | 'MANTECA'; actionKey?: string | null; reasonCode?: string | null }) =>
            rejection.actionKey &&
            (rejection.provider === 'MANTECA' ||
                rejection.reasonCode === 'residence_unresolved' ||
                rejection.actionKey.startsWith('supplement:'))
                ? handleStartAction(rejection.actionKey, rejection.provider === 'MANTECA' ? 'local' : 'bank')
                : handleSelfHealResubmit(rejection.provider, undefined, rejection.actionKey),
        [handleStartAction, handleSelfHealResubmit]
    )

    const handleFixableGate = useCallback(
        (provider: 'BRIDGE' | 'MANTECA', gate: { actionKey?: string; reason?: { code?: string } }) =>
            handleFixableRejection({ provider, actionKey: gate.actionKey, reasonCode: gate.reason?.code }),
        [handleFixableRejection]
    )

    // 30s timeout for preparing phase + elapsed time counter for progressive copy
    useEffect(() => {
        if (modalPhase === 'preparing' && (isVerificationProgressModalOpen || forceShowModal) && !preparingTimedOut) {
            clearPreparingTimer()
            preparingTimerRef.current = setTimeout(() => {
                setPreparingTimedOut(true)
            }, PREPARING_TIMEOUT_MS)
            preparingElapsedIntervalRef.current = setInterval(() => {
                setPreparingElapsed((prev) => prev + 1)
            }, 1000)
        } else {
            clearPreparingTimer()
            if (modalPhase !== 'preparing') {
                setPreparingElapsed(0)
            }
        }
    }, [modalPhase, preparingTimedOut, clearPreparingTimer, isVerificationProgressModalOpen, forceShowModal])

    // phase transitions driven by rail tracking
    useEffect(() => {
        if (!isVerificationProgressModalOpen && !forceShowModal) return
        if (nextNotice && (modalPhase === 'preparing' || modalPhase === 'bridge_tos')) {
            showCompletionNotice(nextNotice)
            return
        }
        if (modalPhase === 'preparing') {
            if (supplementInReview && !supplementKey) {
                clearPreparingTimer()
                completeFlow()
                return
            }
            if (supplementKey) {
                clearPreparingTimer()
                if (submittedSupplementsRef.current.has(supplementKey)) completeFlow()
                else askForSupplement(supplementKey)
                return
            }
            if (allBlocked) {
                clearPreparingTimer()
                setForceShowModal(false)
                setModalPhase('verifying')
                closeVerificationProgressModal()
                return
            }
            if (needsTos) {
                setModalPhase('bridge_tos')
                clearPreparingTimer()
            } else if (allSettled) {
                setModalPhase('complete')
                clearPreparingTimer()
            }
        } else if (modalPhase === 'bridge_tos') {
            if (allSettled && !needsTos) {
                setModalPhase('complete')
            }
        }
    }, [
        modalPhase,
        needsTos,
        allSettled,
        allBlocked,
        supplementKey,
        supplementInReview,
        completeFlow,
        askForSupplement,
        clearPreparingTimer,
        closeVerificationProgressModal,
        nextNotice,
        showCompletionNotice,
        isVerificationProgressModalOpen,
        forceShowModal,
    ])

    const handleAcceptTerms = useCallback(async () => {
        const generation = flowGenerationRef.current
        setIsLoadingTos(true)
        setTosError(null)

        try {
            const response = await getBridgeTosLink()
            if (generation !== flowGenerationRef.current) return

            if (response.error || !response.data?.tosLink) {
                setTosError(
                    response.error || 'Could not load terms. You can accept them later from your activity feed.'
                )
                return
            }

            setTosLink(response.data.tosLink)
            confirmedTosGeneration.current = null
            setShowTosIframe(true)
            posthog.capture(ANALYTICS_EVENTS.KYC_TOS_OPENED)
        } catch (err) {
            if (generation !== flowGenerationRef.current) return
            Sentry.captureException(err, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_open' } })
            setTosError('Something went wrong. You can accept terms later from your activity feed.')
        } finally {
            if (generation === flowGenerationRef.current) setIsLoadingTos(false)
        }
    }, [])

    const handleTosIframeClose = useCallback(
        async (source: IframeCloseSource = 'manual') => {
            if (finishedRef.current || completionNoticeRef.current) return
            const generation = flowGenerationRef.current
            setShowTosIframe(false)

            if (source === 'manual') return
            if (confirmedTosGeneration.current === generation) return
            confirmedTosGeneration.current = generation

            setModalPhase('preparing')
            try {
                const outcome = await resolveBridgeTosClose(fetchUser, source)
                if (generation !== flowGenerationRef.current || completionNoticeRef.current) return
                if (outcome !== 'accepted') {
                    if (outcome !== 'not-accepted' || source === 'tos_accepted') {
                        setPreparingTimedOut(true)
                        return
                    }
                    setModalPhase('bridge_tos')
                    setTosError("The terms weren't accepted. You can accept them later from your activity feed.")
                    return
                }
                const refreshed = await fetchUser()
                if (generation !== flowGenerationRef.current || completionNoticeRef.current) return
                const projected = projectCapabilitiesForSubmittedActions(
                    refreshed?.capabilities,
                    getSubmittedProviderActionKeys(actionOwnerRef.current)
                )
                const signals = deriveCapabilityPhaseSignals(projected, undefined, undefined, actionScopeRef.current)
                if (signals.completionNotice) showCompletionNotice(signals.completionNotice)
                else if (signals.allSettled) completeFlow()
                else {
                    setModalPhase('preparing')
                    setForceShowModal(true)
                }
            } catch (err) {
                if (generation !== flowGenerationRef.current || completionNoticeRef.current) return
                Sentry.captureException(err, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'tos_confirm' } })
                setPreparingTimedOut(true)
            }
        },
        [fetchUser, completeFlow, showCompletionNotice]
    )

    const handleModalClose = useCallback(() => {
        if (completionNoticeRef.current) {
            completeFlow()
            return
        }
        flowGenerationRef.current += 1
        posthog.capture(ANALYTICS_EVENTS.KYC_ABANDONED, { phase: modalPhase })
        isRealtimeFlowRef.current = false
        isSelfHealFlowRef.current = false
        clearActionScope()
        setForceShowModal(false)
        setModalPhase('verifying')
        clearPreparingTimer()
        closeVerificationProgressModal()
    }, [clearPreparingTimer, closeVerificationProgressModal, modalPhase, completeFlow, clearActionScope])

    const handleStartSupplement = useCallback(async () => {
        if (!pendingSupplement) return
        setForceShowModal(false)
        setModalPhase('verifying')
        clearPreparingTimer()
        await handleStartAction(pendingSupplement)
    }, [pendingSupplement, clearPreparingTimer, handleStartAction])

    const handleSkipSupplement = useCallback(() => {
        handleModalClose()
        setModalPhase('verifying')
    }, [handleModalClose])

    useEffect(() => {
        return () => {
            flowGenerationRef.current += 1
            clearPreparingTimer()
        }
    }, [clearPreparingTimer])

    const isModalOpen = isVerificationProgressModalOpen || forceShowModal

    const preparingStage = useMemo<'initial' | 'configuring' | 'slow'>(() => {
        if (preparingElapsed < 3) return 'initial'
        if (preparingElapsed < 8) return 'configuring'
        return 'slow'
    }, [preparingElapsed])

    const depositBlocked =
        !showWrapper &&
        allBlocked &&
        !supplementKey &&
        modalPhase === 'preparing' &&
        actionScope !== 'card' &&
        actionScope !== 'local'
    const getActionKey = useCallback(() => actionKeyRef.current, [])
    const getSubmittedActionKey = useCallback(() => submittedActionKeyRef.current, [])

    return {
        blockIfFinal,
        showVerificationReview,
        dismissVerificationReview,
        handleRestartIdentity,
        handleSelfHealResubmit,
        handleStartAction,
        getActionKey,
        getSubmittedActionKey,
        isProviderRequest,
        handleFixableRejection,
        handleFixableGate,
        isLoading,
        error: error ?? (depositBlocked ? t('railsUnavailableError') : null),
        isTerminalError: isTerminalError || depositBlocked,
        liveKycStatus,

        // SDK wrapper
        showWrapper,
        accessToken,
        handleClose,
        handleSdkClose: handleClose,
        handleSdkComplete,
        handleSdkSubmitted,
        refreshToken,
        isActionFlow,

        // post-submit progress & ToS modal
        isModalOpen,
        modalPhase,
        handleModalClose,
        handleAcceptTerms,
        handleStartSupplement,
        handleSkipSupplement,
        completeFlow,
        tosError,
        isLoadingTos,
        preparingTimedOut,
        preparingStage,
        completionNotice,

        // ToS iframe
        tosLink,
        showTosIframe,
        handleTosIframeClose,
    }
}
