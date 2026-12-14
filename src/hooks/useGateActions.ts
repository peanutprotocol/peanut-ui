'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useModalsContext } from '@/context/ModalsContext'
import { ADDITIONAL_VERIFICATION_ROUTE } from '@/constants/kyc.consts'
import type { KYCRegionIntent } from '@/app/actions/types/sumsub.types'
import type { DepositCorridor } from '@/features/deposit-accounts/types'
import { informationRequestHref } from '@/features/information-requests/informationRequestRoutes'
import { useCapabilities } from '@/hooks/useCapabilities'
import type { useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import { gateRemedy, gateSupportCase, type GateState } from '@/utils/capability-gate'
import { buildSupportCaseMessage, SUPPORT_CASE_MESSAGE_KEYS } from '@/utils/contact-support.utils'
import {
    entryFeature,
    paperworkVerificationEntryRoute,
    paperworkVerificationFeaturePath,
} from '@/features/paperwork-verification/paperworkVerificationEntry'

type GateFlow = Pick<ReturnType<typeof useSumsubKycFlow>, 'handleRestartIdentity' | 'handleFixableGate'>

/** What a fresh start needs: the provider whose fix it is, and where verification opens. */
export interface GateStart {
    provider: 'BRIDGE' | 'MANTECA'
    intent?: KYCRegionIntent
    targetCountry?: string
    corridor?: DepositCorridor
}

/**
 * The CTA behind every bank gate, in one place (see {@link gateRemedy}).
 */
export function useGateActions(flow: GateFlow) {
    const router = useRouter()
    const { setIsSupportModalOpen, openSupportWithMessage } = useModalsContext()
    const t = useTranslations('kyc')
    const openBankRequest = useCapabilities()?.capabilities?.features?.bank?.informationRequest
    const { handleRestartIdentity, handleFixableGate } = flow

    const verify = useCallback(
        async (gate: GateState, start: GateStart) => {
            const remedy = gateRemedy(gate)
            switch (remedy) {
                case 'restart-identity':
                    await handleRestartIdentity()
                    return
                case 'information-request': {
                    const requestId =
                        gate.kind === 'fixable-rejection'
                            ? (gate.informationRequestId ??
                              (openBankRequest?.state === 'open' ? openBankRequest.id : undefined))
                            : undefined
                    if (requestId) router.push(informationRequestHref(requestId))
                    return
                }
                case 'provider-fix':
                    if (gate.kind === 'fixable-rejection') await handleFixableGate(start.provider, gate)
                    return
                case 'hosted-check':
                    router.push(ADDITIONAL_VERIFICATION_ROUTE)
                    return
                case 'questions':
                    if (gate.kind === 'fixable-rejection' && gate.nextAction?.feature)
                        router.push(paperworkVerificationFeaturePath(gate.nextAction.feature))
                    return
                case 'verify':
                case 'enroll': {
                    const path = await paperworkVerificationEntryRoute({
                        intent: start.intent,
                        corridor: start.corridor,
                        targetCountry: start.targetCountry,
                    })
                    const fallbackFeature = entryFeature(start)
                    router.push(
                        path ?? (fallbackFeature ? paperworkVerificationFeaturePath(fallbackFeature) : '/verify')
                    )
                    return
                }
                default:
                    return
            }
        },
        [router, openBankRequest, handleRestartIdentity, handleFixableGate]
    )

    const contactSupport = useCallback(
        (gate: GateState) => {
            const supportCase = gateSupportCase(gate)
            if (!supportCase || gate.kind !== 'blocked-rejection') {
                setIsSupportModalOpen(true)
                return
            }
            openSupportWithMessage(
                buildSupportCaseMessage(supportCase, t(SUPPORT_CASE_MESSAGE_KEYS[supportCase]), gate.reason)
            )
        },
        [setIsSupportModalOpen, openSupportWithMessage, t]
    )

    return { verify, contactSupport }
}
