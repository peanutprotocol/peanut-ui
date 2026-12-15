'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/0_Bruddle/Button'
import { Callout } from '@/components/0_Bruddle/Callout'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { useAuth } from '@/context/authContext'
import { getKycFeatures } from '@/app/actions/kyc-workflow'
import type { FeatureReverificationEntry } from '@/app/actions/types/kyc-reverification.types'
import { identityRejection } from '@/utils/identity-rejection.utils'
import { currentReverificationDestination, featureReverificationPath } from '@/utils/kyc-reverification'
import { useKycControl } from './analytics'
import { ResidenceNotSupportedScreen } from './components/ResidenceNotSupportedScreen'
import { ReviewScreen } from './components/StatusScreens'
import { StepsScreen } from './components/StepsScreen'
import { VerifyFooter, VerifyHeroLayout } from './components/VerifyLayout'
import {
    clearReverificationStorage,
    REVERIFICATION_INVITATION_COPY,
    REVERIFICATION_REFUSAL_COPY,
    reverificationResumeKey,
    reverificationStorageKey,
} from './reverificationStorage'
import { useFeatureReverificationStart } from './useFeatureReverificationStart'

type Props = {
    entry: FeatureReverificationEntry
    onBack: () => void
    onResolved: () => void
}

export function FeatureReverificationInvitation(props: Props) {
    const owner = useAuth().user?.user?.userId
    return (
        <OwnedReverificationInvitation
            key={JSON.stringify([owner ?? '', props.entry.feature, props.entry.targetProvider])}
            owner={owner}
            {...props}
        />
    )
}

function OwnedReverificationInvitation({ owner, entry: initialEntry, onBack, onResolved }: Props & { owner?: string }) {
    const t = useTranslations('kyc.paperworkVerification')
    const tKyc = useTranslations('kyc')
    const router = useRouter()
    const { fetchUser } = useAuth()
    const controls = useKycControl('feature-reverification-invitation', 'kyc_status')
    const [activeEntry, setActiveEntry] = useState<FeatureReverificationEntry>(initialEntry)
    const [resolution, setResolution] = useState<'pending' | 'refused' | 'blocked' | 'residence-not-supported' | null>(
        null
    )
    const [resolutionError, setResolutionError] = useState<string | null>(null)
    const [reconciling, setReconciling] = useState(false)

    // keep activeEntry synced when the gate hands down a newer plan entry (e.g. attemptId prepared elsewhere)
    useEffect(() => {
        setActiveEntry(initialEntry)
    }, [initialEntry])

    const destination = currentReverificationDestination()
    const storageKey = owner ? reverificationStorageKey(owner, activeEntry.feature) : ''
    const resumeKey = owner ? reverificationResumeKey(storageKey, activeEntry.targetProvider, destination) : ''

    const finishApproved = async () => {
        try {
            await fetchUser?.()
        } catch {
            // refresh failure still lets the gate re-check cleanly
        }
        onResolved()
    }

    const reconcileFeature = async (signal?: AbortSignal) => {
        setReconciling(true)
        try {
            const report = await getKycFeatures(signal)
            if (signal?.aborted) return
            const featureState = report?.[activeEntry.feature]?.state
            if (featureState === 'on' || featureState === 'ready') {
                if (storageKey) clearReverificationStorage(storageKey)
                if (resumeKey) clearReverificationStorage(resumeKey)
                await finishApproved()
                return
            }
            if (featureState === 'refused') {
                if (storageKey) clearReverificationStorage(storageKey)
                if (resumeKey) clearReverificationStorage(resumeKey)
                setResolution('refused')
                return
            }
            if (featureState === 'pending' || featureState === 'setting_up' || featureState === 'action_required') {
                setResolution('pending')
                return
            }
            startFlow.setError(t('loadFailed.description'))
        } catch {
            if (!signal?.aborted) startFlow.setError(t('loadFailed.description'))
        } finally {
            if (!signal?.aborted) setReconciling(false)
        }
    }

    const startFlow = useFeatureReverificationStart({
        owner,
        feature: activeEntry.feature,
        entry: activeEntry,
        storageKey,
        resumeKey,
        fallbackError: t('loadFailed.description'),
        onTrack: (control) => controls.track(control, 'tap'),
        onStarted: ({ entry: started }) => {
            if (started.prepared === false) {
                setActiveEntry(started)
                return
            }
            // navigate with the invitation's entry params so FeatureReverificationFlow derives the same resumeKey
            // and jumps straight into PaperworkVerificationFlow without rendering a second invitation
            router.push(featureReverificationPath(activeEntry, destination))
        },
        onApproved: () => {
            void finishApproved()
        },
        onResolution: (nextResolution, message) => {
            setResolutionError(message)
            if (nextResolution === 'reconcile') {
                void reconcileFeature(startFlow.signal())
                return
            }
            setResolution(nextResolution)
        },
    })

    const handlePrimaryTap = () => {
        // an already-prepared attempt skips POST and opens /verify straight into paperwork
        if (activeEntry.attemptId && activeEntry.prepared !== false) {
            controls.track('continue', 'tap')
            router.push(featureReverificationPath(activeEntry, destination))
            return
        }
        void startFlow.start()
    }

    const goHome = () => router.replace('/home')
    if (resolution === 'residence-not-supported') return <ResidenceNotSupportedScreen onBack={onBack} />
    if (resolution === 'refused' || resolution === 'blocked')
        return (
            <ReviewScreen
                rejection={identityRejection({ retryable: false })}
                copy={{
                    title: t(resolution === 'refused' ? 'reverify.refusalTitle' : 'loadFailed.title'),
                    description:
                        resolutionError ??
                        (resolution === 'refused'
                            ? t(`reverify.${REVERIFICATION_REFUSAL_COPY[activeEntry.feature]}`)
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
                onBack={onBack}
                onContinue={goHome}
            />
        )

    const busy = startFlow.busy || reconciling
    return (
        <VerifyHeroLayout
            screenId="feature-reverification-invitation"
            pose="thinking"
            onBack={onBack}
            title={t('reverify.inviteTitle')}
            description={t(`reverify.${REVERIFICATION_INVITATION_COPY[activeEntry.feature]}`)}
            footer={
                <VerifyFooter
                    actions={
                        <Button
                            variant="primary"
                            data-testid="feature-reverification-open"
                            className="w-full"
                            loading={busy}
                            disabled={busy || startFlow.retryAt > 0}
                            onClick={handlePrimaryTap}
                        >
                            {startFlow.error
                                ? t('loadFailed.retry')
                                : activeEntry.attemptId
                                  ? t('continue')
                                  : t('reverify.start')}
                        </Button>
                    }
                    secondary={
                        <LinkButton
                            data-testid="feature-reverification-not-now"
                            disabled={busy}
                            onClick={() => {
                                controls.track('not_now', 'tap')
                                onBack()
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
