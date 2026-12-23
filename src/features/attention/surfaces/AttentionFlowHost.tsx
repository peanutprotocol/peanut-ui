'use client'

import { useState, type ReactNode } from 'react'
import { BridgeTosStep } from '@/components/Kyc/BridgeTosStep'
import { USER } from '@/constants/query.consts'
import { DEPOSIT_ACCOUNTS_QUERY_KEY } from '@/features/deposit-accounts/useDepositAccounts'
import type { NextAction } from '@/types/capabilities'
import { useDocumentRequestFlow } from '@/hooks/useDocumentRequestFlow'
import { useOptionalQueryClient } from '@/hooks/useOptionalQueryClient'
import { useQrIdentityCheck } from '@/features/payments/flows/qr-pay/useQrIdentityCheck'
import { bridgeTosCountryForAction } from '@/utils/bridge-tos.utils'
import { AttentionFlowContext } from './AttentionFlowContext'

export function AttentionFlowHost({ children }: { children: ReactNode }) {
    const queryClient = useOptionalQueryClient()
    const document = useDocumentRequestFlow()
    const qr = useQrIdentityCheck()
    const [tosTask, setTosTask] = useState<NextAction | null>(null)
    return (
        <AttentionFlowContext.Provider value={{ document, qr, tosTask, setTosTask }}>
            {children}
            {document.modals}
            {qr.modals}
            {tosTask && (
                <BridgeTosStep
                    visible
                    country={bridgeTosCountryForAction(tosTask)}
                    actionKey={tosTask.key}
                    onAccepted={() => {
                        void queryClient?.invalidateQueries({ queryKey: [USER] })
                        void queryClient?.invalidateQueries({ queryKey: DEPOSIT_ACCOUNTS_QUERY_KEY })
                    }}
                    onComplete={() => setTosTask(null)}
                    onSkip={() => setTosTask(null)}
                />
            )}
        </AttentionFlowContext.Provider>
    )
}
