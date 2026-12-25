'use client'

import type { ReactNode } from 'react'
import type { KycActivationFeature } from '@/app/actions/kyc-feature-activation'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useKycDegraded } from '@/hooks/useKycDegraded'
import Loading from '@/components/Global/Loading'
import { VerificationOutage } from './components/LoadScreens'
import type { ReportScope } from '@/features/kyc-features/report'
import type { RailOperation } from '@/types/capabilities'
import { CurrencyRefusalScreen } from '@/features/add-money/CurrencyRefusalScreen'
import { KycFeatureActivationStatus } from './KycFeatureActivationStatus'
import { useKycFeatureActivation } from './useKycFeatureActivation'
import { useArsSetupWait } from './useArsSetupWait'
import { useLocalAccountWaitTracking } from './useLocalAccountWaitTracking'
import { useBridgeTermsAcceptance } from './useBridgeTermsAcceptance'
import { ArsSetupWaitScreen } from './components/ArsSetupWaitScreen'
import { FeatureSettingUpScreen } from './components/StatusScreens'
import { BankSetupDrawer } from './components/BankSetupDrawer'

export function KycFeatureActivationGate({
    feature,
    children,
    scope,
    selectedCurrency,
    startOnArrival,
    operation,
}: {
    /** `pix` opens with no gate in front: the Pix screens open it themselves (`PixAccountOpening`). */
    feature: Exclude<KycActivationFeature, 'pix'>
    children: ReactNode
    scope?: ReportScope
    selectedCurrency?: string
    /** Open the account without the set-up screen: the user picked it on the screen before. Bank always does. */
    startOnArrival?: boolean
    /** Which money movement this gate guards; only `'deposit'` offers an alternate add-money route on refusal. */
    operation?: RailOperation
}) {
    const degraded = useKycDegraded()
    // Bank shows no set-up page (Aleks, 2026-12-04): it starts on arrival, or, while Bridge's terms are
    // owed, the hook holds the start and the page opens `BankSetupDrawer` over itself.
    const activation = useKycFeatureActivation(feature, {
        scope,
        enabled: !degraded,
        selectedCurrency,
        startOnArrival: startOnArrival || feature === 'bank',
    })
    const terms = useBridgeTermsAcceptance()
    useLocalAccountWaitTracking(activation, selectedCurrency)
    const arsWait = useArsSetupWait(activation, feature, selectedCurrency, scope, degraded)
    const onBack = useSafeBack('/home')
    if (activation.allowed) return <>{children}</>
    if (degraded) return <VerificationOutage onBack={onBack} />
    if (!activation.userReady || activation.planProbing) return <Loading variant="mascot" />
    if (feature === 'bank' && !activation.result && !activation.selectedStatus && !activation.reverification) {
        // terms owed: the drawer over the page; a dismiss goes back, or Home with no history (useSafeBack)
        if (activation.bridgeTerms)
            // nothing loads behind it: the page waits for the acceptance; a failed set-up then shows the page's own failure
            return (
                <BankSetupDrawer
                    open
                    onOpenChange={(open) => !open && onBack()}
                    documents={activation.bridgeTerms}
                    busy={terms.accepting || activation.isLoading}
                    failed={terms.failed}
                    onAccept={() =>
                        void terms.accept().then((accepted) => {
                            if (accepted) void activation.activate()
                        })
                    }
                />
            )
        // no terms owed: the activation started on arrival; its answer replaces this
        return <Loading variant="mascot" />
    }
    if (arsWait.waiting)
        return (
            <ArsSetupWaitScreen
                loader={<FeatureSettingUpScreen currency="ARS" onBack={onBack} />}
                takingLong={arsWait.takingLong}
                addingMoney={operation === 'deposit'}
                onBack={onBack}
            />
        )
    const report = activation.selectedStatus ?? (activation.result?.kind === 'report' ? activation.result.report : null)
    // A bank refusal reads the same with or without a currency picked: the reason, then support.
    if ((selectedCurrency || (feature === 'bank' && activation.selectedStatus)) && report?.state === 'refused')
        return (
            <CurrencyRefusalScreen
                currency={selectedCurrency}
                reason={report.reason}
                message={activation.selectedStatus?.message}
                operation={operation}
                onBack={onBack}
            />
        )
    return (
        <KycFeatureActivationStatus
            feature={feature}
            result={activation.result}
            reverification={activation.reverification}
            onReverificationResolved={activation.clearReverification}
            accountCurrency={selectedCurrency}
            accountStatus={activation.selectedStatus}
            isLoading={activation.isLoading}
            onRetry={() => void activation.activate()}
            onBack={onBack}
        />
    )
}
