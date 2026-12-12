'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useEeaUpliftFunnel } from '@/hooks/useEeaUpliftFunnel'
import { useMultiPhaseKycFlow } from '@/hooks/useMultiPhaseKycFlow'
import type { NextAction } from '@/types/capabilities'
import { upliftTriggerFromAdvisory } from '@/utils/eea-uplift.utils'
import { bridgeDocumentActionKey, isBridgeDocumentTask } from '@/utils/bridge-tasks.utils'
import { isNonUnifiedBridgeAction } from '@/utils/capability-gate'

/**
 * Starts a Sumsub step from wherever it is shown: the task card or the Home
 * carousel slide. The step is Bridge's future-dated document request, a bank
 * account's blocking document step, or the local account's step (Manteca's
 * bank step, PEP or UIF ask). The local account's step needs `provider` set to
 * Manteca: Bridge's resubmit has nothing open for it and answers 404.
 *
 * `modals` must stay mounted after the request disappears from the list, so a
 * flow in progress survives the capability refetch. `error` is set only after
 * a start this hook made has failed, so the caller can show it and never leave
 * a tap as a silent no-op.
 */
export function useDocumentRequestFlow(): {
    /** `provider`: whose step a bank document task is (`bridgeDocumentTaskProvider`); Bridge when not given */
    start: (task: NextAction, reasonCode?: string, provider?: 'BRIDGE' | 'MANTECA') => void
    /** key of the request the user last started */
    startedTaskKey: string | null
    isLoading: boolean
    error: string | null
    modals: ReactNode
} {
    const router = useRouter()
    const openBankRequest = useCapabilities()?.capabilities?.features?.bank?.informationRequest
    const [startedTaskKey, setStartedTaskKey] = useState<string | null>(null)
    const {
        trackStarted: trackUpliftStarted,
        trackCompleted: trackUpliftCompleted,
        reset: resetUpliftFunnel,
    } = useEeaUpliftFunnel('verification-tasks')
    const kycFlow = useMultiPhaseKycFlow({
        onKycApproved: () => trackUpliftCompleted(),
        onManualClose: resetUpliftFunnel,
    })
    const { handleSelfHealResubmit, handleFixableRejection } = kycFlow

    const start = useCallback(
        (task: NextAction, reasonCode?: string, provider: 'BRIDGE' | 'MANTECA' = 'BRIDGE') => {
            setStartedTaskKey(task.key)
            const actionKey = isBridgeDocumentTask(task) ? bridgeDocumentActionKey(task) : task.key
            if (
                provider === 'BRIDGE' &&
                openBankRequest?.state === 'open' &&
                !isNonUnifiedBridgeAction(task) &&
                !isNonUnifiedBridgeAction(actionKey)
            ) {
                router.push(informationRequestHref(openBankRequest.id))
                return
            }
            const upliftTrigger = task.effectiveDate
                ? upliftTriggerFromAdvisory({
                      effectiveDate: task.effectiveDate,
                      actionKey: task.key,
                      requirementKey: task.requirementKey,
                  })
                : null
            if (upliftTrigger) trackUpliftStarted(upliftTrigger)
            // The self-heal resubmit route tags the action so the completed
            // submission reaches the payment partner; a plain start-action token
            // would drop the answers.
            if (isBridgeDocumentTask(task)) {
                void handleFixableRejection({
                    provider,
                    actionKey: bridgeDocumentActionKey(task),
                    reasonCode,
                })
            } else {
                void handleSelfHealResubmit('BRIDGE', task.requirementKey)
            }
        },
        [router, openBankRequest, handleSelfHealResubmit, handleFixableRejection, trackUpliftStarted]
    )

    return {
        start,
        startedTaskKey,
        isLoading: kycFlow.isLoading,
        error: startedTaskKey && !kycFlow.isLoading ? kycFlow.error : null,
        modals: <SumsubKycModals flow={kycFlow} />,
    }
}
