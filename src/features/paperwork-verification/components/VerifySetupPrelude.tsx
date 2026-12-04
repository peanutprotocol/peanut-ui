'use client'

import * as Sentry from '@/utils/sentry-lazy'
import { criticalFlowTags } from '@/utils/sentry-critical-flow'
import { type MutableRefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { useQueryState } from 'nuqs'
import { useQuery } from '@tanstack/react-query'
import { useToast } from '@/components/0_Bruddle/Toast'
import { setupSteps } from '@/components/Setup/Setup.consts'
import type { ScreenId } from '@/components/Setup/Setup.types'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import { updateUserById } from '@/app/actions/users'
import { getKycDetails, savePaperworkVerificationFeatures } from '@/app/actions/kyc-paperwork-verification'
import type { KycPlanNeed } from '@/app/actions/types/kyc-workflow.types'
import { useAuth } from '@/context/authContext'
import { SetupFlowProvider, useSetupFlowContext } from '@/features/setup/SetupFlowContext'
import { featuresFromPaymentPlan } from '@/features/setup/paymentChannels'
import { SETUP_SCREEN_PARAM, useSetupFlow } from '@/hooks/useSetupFlow'
import { storeDeclaredResidence, storeSecondResidence } from '@/utils/declared-residence.storage'
import { dispatchBackPress } from '@/utils/back-handler'
import { ExitButton } from './ExitButton'
import { LoadFailed, VerifyLoading } from './LoadScreens'

const SCREEN_FOR_NEED: Record<KycPlanNeed, ScreenId> = { residence: 'residence', features: 'payment-plan' }
const PRELUDE_ORDER: KycPlanNeed[] = ['residence', 'features']

/**
 * An older account the plan cannot ask questions for yet: it has no declared
 * residence, or no plan for adding money and spending. Signup's own screens
 * collect them (the same components, copy and saves), then /verify reloads.
 */
export function VerifySetupPrelude({
    needs,
    onDone,
    onExit,
}: {
    needs: KycPlanNeed[]
    onDone: () => Promise<void>
    onExit: () => void
}) {
    const screens = useMemo(
        () => PRELUDE_ORDER.filter((need) => needs.includes(need)).map((need) => SCREEN_FOR_NEED[need]),
        [needs]
    )
    // The save reads the answers held inside the provider, so the provider gets a stable trampoline.
    const finish = useRef<() => Promise<void>>(async () => {})
    const onFinish = useCallback(() => finish.current(), [])
    return (
        <SetupFlowProvider masterScreenIds={screens} onFinish={onFinish}>
            <PreludeScreens screens={screens} needs={needs} onDone={onDone} onExit={onExit} finish={finish} />
        </SetupFlowProvider>
    )
}

function PreludeScreens({
    screens,
    needs,
    onDone,
    onExit,
    finish,
}: {
    screens: ScreenId[]
    needs: KycPlanNeed[]
    onDone: () => Promise<void>
    onExit: () => void
    finish: MutableRefObject<() => Promise<void>>
}) {
    const tCommon = useTranslations('common')
    const toast = useToast()
    const { user } = useAuth()
    const context = useSetupFlowContext()
    const { setSteps, setResidenceCountry, residenceCountry, nationalityCountry, setNationalityCountry } = context
    const [, setScreenParam] = useQueryState(SETUP_SCREEN_PARAM)

    useLayoutEffect(() => setSteps(setupSteps.filter((step) => screens.includes(step.screenId))), [screens, setSteps])
    // the payment plan's options follow the residence, which a features-only visit already has
    const declared = user?.residence?.declared?.country ?? user?.residence?.verified?.country
    useLayoutEffect(() => {
        if (!needs.includes('residence') && declared && !residenceCountry) setResidenceCountry(declared)
    }, [needs, declared, residenceCountry, setResidenceCountry])
    // A new residence keeps the nationality the user gave: a blank one saves as the residence (TASK-25678), so
    // the residence screen waits for a successful read; a failed one must not save over the given nationality.
    const details = useQuery({
        queryKey: ['verify-prelude-details', user?.user?.userId],
        queryFn: getKycDetails,
        enabled: needs.includes('residence') && !!user?.user?.userId,
        retry: 1,
    })
    const givenNationality = details.data?.nationality
    useLayoutEffect(() => {
        if (givenNationality && !nationalityCountry) setNationalityCountry(givenNationality)
    }, [givenNationality, nationalityCountry, setNationalityCountry])

    const save = useCallback(async (): Promise<void> => {
        const failed = () => void toast.error(tCommon('genericError'))
        const userId = user?.user?.userId
        const { nationalityCountry, fundingChannel, paymentChannel } = context
        if (needs.includes('residence')) {
            const result = await updateUserById({
                userId,
                residenceCountry,
                nationality: nationalityCountry || residenceCountry,
            }).catch((error) => {
                Sentry.captureException(error, { tags: { ...criticalFlowTags('kyc'), kyc_step: 'residence_save' } })
                return { error: 'failed' }
            })
            if (!userId || result?.error) {
                if (
                    userId &&
                    result?.error &&
                    'failureKind' in result &&
                    (result.failureKind !== 'http' ||
                        ('status' in result && typeof result.status === 'number' && result.status >= 500))
                )
                    Sentry.captureException(new Error('KYC residence save failed'), {
                        tags: { ...criticalFlowTags('kyc'), kyc_step: 'residence_save' },
                    })
                return failed()
            }
            storeDeclaredResidence(userId, residenceCountry)
            storeSecondResidence(userId, null)
        }
        if (needs.includes('features') && fundingChannel && paymentChannel) {
            const result = await savePaperworkVerificationFeatures(
                featuresFromPaymentPlan(fundingChannel, paymentChannel)
            )
            if (result.kind === 'failed') return failed()
        }
        await setScreenParam(null)
        await onDone()
    }, [user, context, needs, residenceCountry, toast, tCommon, setScreenParam, onDone])
    useLayoutEffect(() => {
        finish.current = save
    }, [finish, save])

    if (details.isLoading) return <VerifyLoading onBack={onExit} />
    if (details.isError) return <LoadFailed onRetry={() => void details.refetch()} onHome={onExit} />
    return <PreludeStep screens={screens} onExit={onExit} />
}

function PreludeStep({ screens, onExit }: { screens: ScreenId[]; onExit: () => void }) {
    const { step, currentIndex, direction, handleBack, setScreenId } = useSetupFlow()
    useEffect(() => {
        if (currentIndex < 0) setScreenId(screens[0], { history: 'replace' })
    }, [currentIndex, screens, setScreenId])
    if (!step) return <VerifyLoading onBack={onExit} />
    const View = step.component
    return (
        <SetupShell
            screenId={step.screenId}
            showBackButton
            // A step's own sub-view (the residence comparison) takes Back first; back from the
            // first screen leaves verification, as /verify's own first screen does.
            onBack={() => {
                if (!dispatchBackPress()) (currentIndex === 0 ? onExit : handleBack)()
            }}
            // these answers are saved only on the last screen, so the drawer says they are not saved yet
            close={<ExitButton onExit={onExit} screenId={step.screenId} progressSaved={false} />}
            direction={direction}
        >
            <View />
        </SetupShell>
    )
}
