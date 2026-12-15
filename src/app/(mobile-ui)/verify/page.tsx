'use client'

import { Suspense, useState } from 'react'
import { useRouter } from 'next/navigation'
import { parseAsStringEnum, useQueryState } from 'nuqs'
import { useOptionalAuth } from '@/context/authContext'
import { useKycDegraded } from '@/hooks/useKycDegraded'
import { LoadFailed, VerificationOutage } from '@/features/paperwork-verification/components/LoadScreens'
import { ResidenceNotSupportedScreen } from '@/features/paperwork-verification/components/ResidenceNotSupportedScreen'
import { FeatureReverificationFlow } from '@/features/paperwork-verification/FeatureReverificationFlow'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useKycGateScreen } from '@/components/Setup/redesign/KycGate/useKycGateScreen'
import { AddFeatureFlow } from '@/features/paperwork-verification/AddFeatureFlow'
import { IdentityRestartFlow } from '@/features/paperwork-verification/IdentityRestartFlow'
import { PaperworkVerificationFlow } from '@/features/paperwork-verification/PaperworkVerificationFlow'
import { VERIFY_RESTART_PARAM } from '@/features/paperwork-verification/paperworkVerificationEntry'
import {
    PaperworkVerificationTrackingProvider,
    type PaperworkVerificationTrackingContext,
} from '@/features/paperwork-verification/analytics'

function VerifyPage() {
    const [feature] = useQueryState('feature', parseAsStringEnum(['bank', 'card', 'local'] as const))
    const [mode] = useQueryState('mode')
    const [returnTo] = useQueryState('returnTo')
    const [targetProvider] = useQueryState(
        'targetProvider',
        parseAsStringEnum(['RAIN', 'BRIDGE', 'MANTECA', 'AVENIA'] as const)
    )
    const [restart] = useQueryState(VERIFY_RESTART_PARAM, parseAsStringEnum(['1'] as const))
    const [step] = useQueryState('step')
    const [reason] = useQueryState('reason', parseAsStringEnum(['residence_not_supported'] as const))
    const auth = useOptionalAuth()
    const [latchedRestart, setLatchedRestart] = useState(false)
    const [completedRestart, setCompletedRestart] = useState(false)
    const leavingRestart = Boolean(feature) || mode === 'reverify' || step === 'review'
    if (leavingRestart && (latchedRestart || (step === 'review' && !completedRestart))) {
        if (latchedRestart) setLatchedRestart(false)
        if (step === 'review' && !completedRestart) setCompletedRestart(true)
    }
    // An unsubmitted identity restart keeps `status: 'verified'` so working rails stay open,
    // but opening bare /verify must resume the open ID check instead of showing "ID verified" (TASK-25960).
    // Latch once entered so background /users/me refetches cannot tear down an active Sumsub session,
    // and never re-enter after handing off to step=review while cached restartPending clears.
    const shouldEnterOpenRestart =
        !feature &&
        mode !== 'reverify' &&
        !step &&
        !completedRestart &&
        auth?.user?.identityVerification?.restartPending === true
    if (shouldEnterOpenRestart && !latchedRestart) setLatchedRestart(true)
    const openRestart = !leavingRestart && (latchedRestart || shouldEnterOpenRestart)
    const router = useRouter()
    const exit = useSafeBack('/home')
    const degraded = useKycDegraded()
    // the gate before the account is unlocked: every start of the ID check lands on it while it applies;
    // closing the gate splash always goes Home (never back to Settings or another sub-screen)
    const gateScreen = useKycGateScreen(() => router.push('/home'))
    if (reason === 'residence_not_supported') return <ResidenceNotSupportedScreen onBack={exit} />
    if (gateScreen) return gateScreen
    if (degraded) {
        // The flow the user was opening, as the flow itself would report it.
        const tracking: PaperworkVerificationTrackingContext =
            mode === 'reverify' && feature
                ? { flow: 'paperwork_verification', residence: null, purpose: 'reverify_for_feature', feature }
                : restart || openRestart
                  ? { flow: 'paperwork_verification', residence: null, restart: true }
                  : feature
                    ? { flow: 'add_later', residence: null, feature }
                    : { flow: 'paperwork_verification', residence: null }
        return (
            <PaperworkVerificationTrackingProvider value={tracking}>
                <VerificationOutage onBack={exit} />
            </PaperworkVerificationTrackingProvider>
        )
    }
    if (mode === 'reverify' && feature)
        return (
            <FeatureReverificationFlow
                feature={feature}
                returnTo={returnTo}
                targetProvider={targetProvider}
                onExit={exit}
            />
        )
    if (mode === 'reverify') return <LoadFailed onRetry={exit} onHome={exit} />
    if (restart || openRestart) return <IdentityRestartFlow onExit={exit} />
    // a first-time check ends where it was opened from, when that place passed returnTo (the card step)
    return feature ? (
        <AddFeatureFlow feature={feature} onExit={exit} />
    ) : (
        <PaperworkVerificationFlow returnTo={returnTo} />
    )
}

export default function VerifyRoute() {
    return (
        <Suspense fallback={null}>
            <VerifyPage />
        </Suspense>
    )
}
