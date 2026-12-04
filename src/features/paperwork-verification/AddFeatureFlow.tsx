'use client'

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import Loading from '@/components/Global/Loading'
import {
    getKycQuestions,
    savePaperworkVerificationFeatures,
    type FeatureIntentsResult,
} from '@/app/actions/kyc-paperwork-verification'
import { getKycDocumentPlan } from '@/app/actions/kyc-workflow'
import type {
    PaperworkQuestionsFeature,
    PaperworkVerificationFeature,
    PaperworkVerificationStep,
} from '@/app/actions/types/kyc-paperwork-verification.types'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import {
    stepsLabel,
    trackKycControl,
    trackPaperworkVerification,
    PaperworkVerificationTrackingProvider,
    type PaperworkVerificationTrackingContext,
} from './analytics'
import { QuestionStepScreen } from './components/QuestionStepScreen'
import { composeScreens, phoneJoinsAddress, RESIDENCE_CHANGE_HREF } from './paperworkVerification.utils'
import { FeatureAction } from './FeatureAction'
import { ReplacementDocumentAction } from './ReplacementDocumentAction'
import { FeatureReadyScreen } from './components/StatusScreens'
import { VerifyFooter, VerifyHeroLayout } from './components/VerifyLayout'

/** Adds the feature to the saved set once its answers are in; a feature already there is left as is. */
export async function addKycFeature(feature: PaperworkVerificationFeature): Promise<FeatureIntentsResult> {
    const plan = await getKycDocumentPlan()
    return savePaperworkVerificationFeatures(
        { ...plan.features, [feature]: true },
        { ...plan.features, [feature]: false }
    )
}

type State =
    | { kind: 'loading' }
    | { kind: 'failed' }
    | { kind: 'refused'; copy: string; feature: string }
    | { kind: 'action-required'; action: string }
    | {
          kind: 'asking'
          screens: PaperworkVerificationStep[][]
          at: number
          residence: string | null
          fromBack?: boolean
      }

/** A saved screen keeps its answers, so Back shows them. */
const withValues = (screen: PaperworkVerificationStep[], values: Record<string, string>) =>
    screen.map((step) => ({
        ...step,
        fields: step.fields.map((f) => (f.key in values ? { ...f, value: values[f.key] } : f)),
    }))

/**
 * A feature added after the ID check: the answers that feature still misses,
 * on the main flow's screens (pickers never share a screen with typed fields),
 * then the feature joins the saved set and the providers take it from there.
 * Never a new ID check.
 */
export function AddFeatureQuestions({
    feature: askedFeature,
    requiredStep,
    onBack,
    onDone,
    onReady = onDone,
    onResidence,
}: {
    /** `pix`: Avenia's Pix account asks the step itself and joins no plan, so its answers end the step. */
    feature: PaperworkQuestionsFeature
    /** A step the caller was told is missing (the card application); asked even when the read says answered. */
    requiredStep?: string | null
    onBack: () => void
    onDone: () => void
    onReady?: () => void
    /** the residence the questions were read for, so the screen after them reports it too */
    onResidence?: (residence: string | null) => void
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const tKyc = useTranslations('kyc')
    const router = useRouter()
    // the plan feature the answers add; none for `pix`
    const feature = askedFeature === 'pix' ? null : askedFeature
    const [state, setState] = useState<State>({ kind: 'loading' })
    const [residence, setResidence] = useState<string | null>(null)
    const tracking = useMemo<PaperworkVerificationTrackingContext>(
        () => ({ flow: 'add_later', feature: feature ?? undefined, residence }),
        [feature, residence]
    )
    const trackingRef = useRef(tracking)
    trackingRef.current = tracking
    const track = useCallback(
        (event: Parameters<typeof trackPaperworkVerification>[1], properties?: Record<string, unknown>) =>
            trackPaperworkVerification(trackingRef.current, event, properties),
        []
    )
    // Called once per finish, whatever the parent re-renders with.
    const onDoneRef = useRef(onDone)
    const onBackRef = useRef(onBack)
    onBackRef.current = onBack
    onDoneRef.current = onDone
    const onReadyRef = useRef(onReady)
    onReadyRef.current = onReady
    const onResidenceRef = useRef(onResidence)
    onResidenceRef.current = onResidence
    const routerRef = useRef(router)
    routerRef.current = router
    const loadRef = useRef<(required?: string | null) => Promise<void>>(async () => {})
    const firstRequired = useRef(requiredStep)

    const finish = useCallback(
        async (afterRequired?: string | null) => {
            if (!feature) return onDoneRef.current()
            try {
                const result = await addKycFeature(feature)
                track(ANALYTICS_EVENTS.KYC_PV_ADD_FEATURE_OUTCOME, {
                    outcome: result.kind,
                    ...(result.kind === 'refused' && { refused_for: result.feature, refused_reason: result.copy }),
                    ...(result.kind === 'questions-missing' && { missing_step: result.step }),
                })
                if (result.kind === 'saved') onDoneRef.current()
                else if (result.kind === 'ready') onReadyRef.current()
                else if (result.kind === 'card-application') routerRef.current.push('/card')
                else if (result.kind === 'refused' || result.kind === 'action-required') setState(result)
                // A step asked a second time with nothing new to answer would loop: stop on the failure screen.
                else if (result.kind === 'questions-missing' && result.step !== afterRequired)
                    await loadRef.current(result.step)
                else setState({ kind: 'failed' })
            } catch {
                track(ANALYTICS_EVENTS.KYC_PV_ADD_FEATURE_OUTCOME, { outcome: 'failed' })
                setState({ kind: 'failed' })
            }
        },
        [feature, track]
    )

    const load = useCallback(
        async (required?: string | null) => {
            setState({ kind: 'loading' })
            try {
                const questions = await getKycQuestions(askedFeature)
                const steps = questions.steps.filter((s) => !s.answered || s.id === required)
                setResidence(questions.residence)
                onResidenceRef.current?.(questions.residence)
                trackingRef.current = { ...trackingRef.current, residence: questions.residence }
                track(ANALYTICS_EVENTS.KYC_PV_ADD_FEATURE_VIEWED, {
                    steps: stepsLabel(steps),
                    missing_steps: steps.length,
                    asked_again: !!required,
                })
                if (!steps.length) return finish(required)
                const asked = { ...questions, steps }
                const screens = composeScreens(asked, phoneJoinsAddress(asked)).map((ids) =>
                    steps.filter((s) => ids.includes(s.id))
                )
                setState({ kind: 'asking', screens, at: 0, residence: questions.residence })
            } catch (error) {
                const failure = error as { status?: number; code?: string } | null
                if (failure?.status === 409 && failure.code === 'existing_verification') return onBackRef.current()
                track(ANALYTICS_EVENTS.KYC_PV_LOAD_FAILED)
                setState({ kind: 'failed' })
            }
        },
        [askedFeature, finish, track]
    )
    loadRef.current = load

    useEffect(() => {
        void load(firstRequired.current)
    }, [load])

    const tracked = (screen: ReactNode) => (
        <PaperworkVerificationTrackingProvider value={tracking}>{screen}</PaperworkVerificationTrackingProvider>
    )
    const tapped = (control: string) => trackKycControl({ ctx: tracking, screenId: 'add-feature' }, control, 'tap')

    if (state.kind === 'loading')
        return (
            <div className="flex h-[calc(100dvh_-_var(--safe-top)_-_var(--safe-bottom))] w-full items-center justify-center bg-background-page">
                <Loading variant="mascot" />
            </div>
        )
    if (state.kind === 'action-required')
        return tracked(<FeatureAction action={state.action} onBack={onBack} onDone={() => onDoneRef.current()} />)
    if (state.kind === 'refused')
        return tracked(
            <VerifyHeroLayout
                pose="sad"
                statusTone="error"
                screenId="add-feature"
                onBack={onBack}
                // a refusal comes from adding a plan feature, so `feature` is set here
                title={feature ? t(`addLater.title.${feature}`) : undefined}
                description={tKyc(
                    state.copy as never,
                    { feature: tKyc(`documents.${state.feature}` as never) } as never
                )}
                footer={
                    <VerifyFooter
                        actions={
                            state.copy === 'supplement.identityDocumentInsufficient' ? (
                                <ReplacementDocumentAction onTap={tapped} returnToFeature />
                            ) : (
                                <Button
                                    className="w-full"
                                    onClick={() => {
                                        tapped('done')
                                        onBack()
                                    }}
                                >
                                    {t('addLater.doneCta')}
                                </Button>
                            )
                        }
                    />
                }
            />
        )
    if (state.kind === 'failed')
        return tracked(
            <VerifyHeroLayout
                pose="sad"
                statusTone="error"
                screenId="add-feature"
                onBack={onBack}
                title={t('loadFailed.title')}
                description={t('loadFailed.description')}
                footer={
                    <VerifyFooter
                        actions={
                            <Button
                                shadowSize="4"
                                className="w-full"
                                onClick={() => {
                                    tapped('retry')
                                    void load(firstRequired.current)
                                }}
                            >
                                {t('loadFailed.retry')}
                            </Button>
                        }
                    />
                }
            />
        )
    return (
        <PaperworkVerificationTrackingProvider value={tracking}>
            <QuestionStepScreen
                key={state.at}
                steps={state.screens[state.at]}
                residence={state.residence}
                feature={askedFeature}
                title={feature === 'local' ? t('addLater.title.local') : undefined}
                startFromEnd={state.fromBack}
                onBack={() => (state.at ? setState({ ...state, at: state.at - 1, fromBack: true }) : onBack())}
                // each screen saves on Continue, so the close leaves from any of them, as on /verify
                onExit={onBack}
                onSaved={(_next, values) => {
                    if (state.at < state.screens.length - 1) {
                        const screens = state.screens.map((screen, i) =>
                            i === state.at ? withValues(screen, values) : screen
                        )
                        setState({ ...state, screens, at: state.at + 1, fromBack: false })
                        return
                    }
                    setState({ kind: 'loading' })
                    void finish()
                }}
                onConflict={(error) =>
                    error === 'unavailable' || error === 'existing_verification' ? onBack() : void load()
                }
                // A verified user's move needs a new residence check, which Accounts runs.
                onChangeResidence={() => router.push(RESIDENCE_CHANGE_HREF)}
            />
        </PaperworkVerificationTrackingProvider>
    )
}

/** /verify?feature=…: the add-later screen, then the "all set" screen back to where the user came from. */
export function AddFeatureFlow({ feature, onExit }: { feature: PaperworkVerificationFeature; onExit: () => void }) {
    const [ready, setReady] = useState(false)
    const [residence, setResidence] = useState<string | null>(null)
    const done = useCallback(() => setReady(true), [])
    if (ready)
        return (
            <PaperworkVerificationTrackingProvider value={{ flow: 'add_later', residence, feature }}>
                <FeatureReadyScreen feature={feature} onDone={onExit} />
            </PaperworkVerificationTrackingProvider>
        )
    return (
        <AddFeatureQuestions
            feature={feature}
            onBack={onExit}
            onDone={done}
            onReady={onExit}
            onResidence={setResidence}
        />
    )
}
