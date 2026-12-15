'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useAuth } from '@/context/authContext'
import { findKycDocumentPlan, candidateDocumentStatus, getKycFeatures } from '@/app/actions/kyc-workflow'
import { captureSessionFence } from '@/utils/session-fence'
import { identityRejection } from '@/utils/identity-rejection.utils'
import type { SumsubKycStatus } from '@/app/actions/types/sumsub.types'
import type { PaperworkVerificationFeature } from '@/app/actions/types/kyc-paperwork-verification.types'
import type { FeatureReverificationEntry } from '@/app/actions/types/kyc-reverification.types'
import { safeReverificationReturnTo } from '@/utils/kyc-reverification'
import { LoadFailed, VerifyLoading } from './components/LoadScreens'
import { ResidenceNotSupportedScreen } from './components/ResidenceNotSupportedScreen'
import { ReviewScreen } from './components/StatusScreens'
import { StepsScreen } from './components/StepsScreen'
import { VerifyFooter, VerifyHeroLayout } from './components/VerifyLayout'
import { PaperworkVerificationFlow } from './PaperworkVerificationFlow'
import { PaperworkVerificationTrackingProvider, useKycControl } from './analytics'
import {
    clearReverificationStorage,
    readReverificationResume,
    REVERIFICATION_INVITATION_COPY,
    REVERIFICATION_REFUSAL_COPY,
    reverificationResumeKey,
    reverificationStorageKey,
    saveReverificationResume,
} from './reverificationStorage'
import { useFeatureReverificationStart } from './useFeatureReverificationStart'

type FlowProps = {
    feature: PaperworkVerificationFeature
    returnTo?: string | null
    targetProvider?: FeatureReverificationEntry['targetProvider'] | null
    onExit: () => void
}

export function FeatureReverificationFlow(props: FlowProps) {
    const owner = useAuth().user?.user.userId
    const returnTo = safeReverificationReturnTo(props.returnTo)
    return (
        <PaperworkVerificationTrackingProvider
            value={{
                flow: 'paperwork_verification',
                residence: null,
                purpose: 'reverify_for_feature',
                feature: props.feature,
            }}
        >
            {owner ? (
                <OwnedReverificationFlow
                    key={JSON.stringify([owner, props.feature, props.targetProvider, returnTo])}
                    {...props}
                    owner={owner}
                    returnTo={returnTo}
                />
            ) : (
                <VerifyLoading onBack={props.onExit} />
            )}
        </PaperworkVerificationTrackingProvider>
    )
}

function OwnedReverificationFlow({
    owner,
    feature,
    returnTo: destination,
    targetProvider,
    onExit,
}: FlowProps & { owner: string }) {
    const t = useTranslations('kyc.paperworkVerification')
    const tKyc = useTranslations('kyc')
    const router = useRouter()
    const routerRef = useRef(router)
    routerRef.current = router
    const controls = useKycControl('reverify-invitation')
    const [loadVersion, setLoadVersion] = useState(0)
    const [entry, setEntry] = useState<FeatureReverificationEntry | null>()
    const [loadUpdating, setLoadUpdating] = useState(false)
    const [resolution, setResolution] = useState<'pending' | 'refused' | 'blocked' | 'residence-not-supported' | null>(
        null
    )
    const [allowReturn, setAllowReturn] = useState(true)
    const [startedStatus, setStartedStatus] = useState<SumsubKycStatus>()
    const candidate = useMemo(
        () => (entry?.attemptId && entry.prepared !== false ? { ...entry, attemptId: entry.attemptId } : undefined),
        [entry]
    )
    const reconciling = useRef(false)
    const storageKey = reverificationStorageKey(owner, feature)
    const resumeKey = reverificationResumeKey(storageKey, targetProvider, destination)

    const startFlow = useFeatureReverificationStart({
        owner,
        feature,
        entry,
        storageKey,
        resumeKey,
        fallbackError: t('loadFailed.description'),
        disabled: Boolean(candidate),
        onTrack: (control) => controls.track(control, 'tap'),
        onStarted: ({ entry: started, status, canReturn }) => {
            setStartedStatus(candidateDocumentStatus(status))
            setAllowReturn(canReturn)
            setEntry(started)
        },
        onApproved: (canReturn, approvedProvider) => {
            router.replace(
                canReturn && (!targetProvider || targetProvider === approvedProvider)
                    ? (destination ?? '/home')
                    : '/home'
            )
            setEntry(undefined)
        },
        onResolution: (nextResolution) => {
            if (nextResolution === 'reconcile') {
                reconciling.current = true
                setEntry(undefined)
                setLoadVersion((version) => version + 1)
                return
            }
            setResolution(nextResolution)
        },
    })
    const clearRequestKey = startFlow.clearRequestKey

    useEffect(() => {
        const controller = new AbortController()
        const fence = captureSessionFence(owner, () => !controller.signal.aborted)
        setEntry(undefined)
        setLoadUpdating(false)
        setResolution(null)
        void Promise.resolve(fence.ready)
            .then(() => (fence.current() ? findKycDocumentPlan('verify', controller.signal, feature) : null))
            .then(async (plan) => {
                if (!fence.current()) return
                if (plan?.unavailableReason === 'residence_not_supported') {
                    setResolution('residence-not-supported')
                    return
                }
                const next = plan?.entry
                const saved = readReverificationResume(resumeKey)
                if (next?.attemptId && !reconciling.current) {
                    const canReturn =
                        next.feature === feature &&
                        (!saved ||
                            (saved.allowReturn &&
                                saved.entry.attemptId === next.attemptId &&
                                saved.entry.targetProvider === next.targetProvider))
                    if (next.prepared !== false) saveReverificationResume(resumeKey, next, canReturn)
                    if (next.prepared === true) clearRequestKey()
                    setAllowReturn(canReturn)
                    setEntry(next)
                } else if (next?.feature === feature && !reconciling.current) {
                    clearReverificationStorage(resumeKey)
                    setEntry(next)
                } else if (plan && !next && saved && !reconciling.current) {
                    setAllowReturn(saved.allowReturn)
                    setEntry(saved.entry)
                } else {
                    const report = await getKycFeatures(controller.signal)
                    if (!fence.current()) return
                    const featureState = report?.[feature]?.state
                    if (featureState === 'on' || featureState === 'ready') {
                        clearReverificationStorage(storageKey)
                        clearReverificationStorage(resumeKey)
                        routerRef.current.replace(destination ?? '/home')
                        return
                    }
                    if (featureState === 'refused') {
                        clearReverificationStorage(storageKey)
                        clearReverificationStorage(resumeKey)
                        setResolution('refused')
                    } else if (
                        featureState === 'pending' ||
                        featureState === 'setting_up' ||
                        featureState === 'action_required'
                    ) {
                        setResolution('pending')
                    }
                    setEntry(null)
                }
            })
            .catch((error: { status?: number; code?: string } | null) => {
                if (!fence.current()) return
                if (error?.status === 403 && error.code === 'residence_not_supported')
                    setResolution('residence-not-supported')
                else {
                    setLoadUpdating(error?.status === 503 || error?.code === 'feature_setup_unavailable')
                    setEntry(null)
                }
            })
        return () => controller.abort()
    }, [clearRequestKey, destination, feature, loadVersion, owner, resumeKey, storageKey])

    useEffect(() => {
        if (entry && !entry.attemptId) controls.trackOnce('invitation', 'open')
    }, [controls, entry])

    const goHome = () => router.replace('/home')
    if (resolution === 'residence-not-supported') return <ResidenceNotSupportedScreen onBack={onExit} />
    if (resolution === 'refused' || resolution === 'blocked')
        return (
            <ReviewScreen
                rejection={identityRejection({ retryable: false })}
                copy={{
                    title: t(resolution === 'refused' ? 'reverify.refusalTitle' : 'loadFailed.title'),
                    description:
                        startFlow.error ??
                        (resolution === 'refused'
                            ? t(`reverify.${REVERIFICATION_REFUSAL_COPY[feature]}`)
                            : t('loadFailed.description')),
                }}
                onHome={goHome}
            />
        )
    if (resolution === 'pending')
        return (
            <StepsScreen
                phase="review"
                title={t('reverify.pendingTitle')}
                note={t('reverify.pendingDescription')}
                onBack={goHome}
                onContinue={goHome}
            />
        )
    if (entry === undefined) return <VerifyLoading onBack={onExit} />
    if (!entry)
        return (
            <LoadFailed
                updating={loadUpdating}
                onRetry={() => setLoadVersion((version) => version + 1)}
                onHome={onExit}
            />
        )

    if (candidate) {
        return (
            <PaperworkVerificationFlow
                candidate={candidate}
                startedStatus={startedStatus}
                returnTo={
                    allowReturn &&
                    candidate.feature === feature &&
                    (!targetProvider || candidate.targetProvider === targetProvider)
                        ? destination
                        : null
                }
            />
        )
    }

    return (
        <VerifyHeroLayout
            pose="thinking"
            screenId="reverify-invitation"
            title={t('reverify.inviteTitle')}
            description={t(`reverify.${REVERIFICATION_INVITATION_COPY[feature]}`)}
            onBack={onExit}
            footer={
                <VerifyFooter
                    actions={
                        <Button
                            variant="primary"
                            className="w-full"
                            onClick={() => void startFlow.start()}
                            loading={startFlow.busy}
                            disabled={startFlow.busy || startFlow.retryAt > 0}
                            data-testid="verify-reverification-start"
                        >
                            {startFlow.error
                                ? t('loadFailed.retry')
                                : entry.attemptId
                                  ? t('continue')
                                  : t('reverify.start')}
                        </Button>
                    }
                    secondary={
                        <LinkButton
                            disabled={startFlow.busy}
                            onClick={() => {
                                controls.track('not_now', 'tap')
                                onExit()
                            }}
                        >
                            {tKyc('bridgeTos.notNow')}
                        </LinkButton>
                    }
                />
            }
        >
            {startFlow.error && (
                <Callout priority="error" className="w-full text-left">
                    {startFlow.error}
                </Callout>
            )}
        </VerifyHeroLayout>
    )
}
