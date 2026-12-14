'use client'

import { type ReactNode, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import Loading from '@/components/Global/Loading'
import NavHeader from '@/components/Global/NavHeader'
import { KycGateModal } from '@/components/Kyc/KycGateModal'
import { KycActionRequired } from '@/components/Kyc/states/KycActionRequired'
import { KycFailed } from '@/components/Kyc/states/KycFailed'
import { KycProcessing } from '@/components/Kyc/states/KycProcessing'
import { KycRegionRestricted } from '@/components/Kyc/states/KycRegionRestricted'
import { useAuth } from '@/context/authContext'
import { useModalsContext } from '@/context/ModalsContext'
import { useIdentityCheckStart } from '@/features/paperwork-verification/useIdentityCheckStart'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useVerification } from '@/hooks/useVerification'
import { useSafeBack } from '@/hooks/useSafeBack'
import { useSendFlowOrigin } from '@/hooks/useSendFlowOrigin'
import { useWebSocket } from '@/hooks/useWebSocket'
import type { SumsubKycStatus } from '@/app/actions/types/sumsub.types'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import { useIdentityRefusal } from '@/features/home/useIdentityRefusal'
import { refusalLineKey } from '@/utils/identity-rejection.utils'
import { isIdentityVerified } from '@/utils/verification'

// Six sequential reads with a capped backoff. A websocket approval can arrive
// ahead of the profile read model; a failed read must not strand this gate.
const APPROVAL_REFRESH_DELAYS_MS = [1000, 2000, 4000, 8000, 8000]

/** All Send → Bank routes share this boundary, including native query routes. */
export function BankSendIdentityGate({ children }: { children: ReactNode }) {
    const { isBankFromSend } = useSendFlowOrigin()
    return isBankFromSend ? <IdentityGate>{children}</IdentityGate> : children
}

function IdentityGate({ children }: { children: ReactNode }) {
    const tNav = useTranslations('navigation')
    const tCommon = useTranslations('common')
    const tRoot = useTranslations()
    const onBack = useSafeBack('/send', { replace: true })
    const control = useKycControl('kyc-status', 'kyc_status')
    const { user, logoutUser, fetchUser } = useAuth()
    const { setIsSupportModalOpen } = useModalsContext()
    const { identity, status, isRegionRestricted, isTerminalFailure, isEmailCollision } = useIdentityVerification()
    const refusal = useIdentityRefusal()
    const { identityVerified: isVerified } = useVerification()
    const identityCheck = useIdentityCheckStart({ source: 'send' })
    const userId = user?.user.userId
    const [liveKycStatus, setLiveKycStatus] = useState<SumsubKycStatus | undefined>(undefined)
    const [approvalRefreshCycle, setApprovalRefreshCycle] = useState(0)
    const [approvalRefreshExhausted, setApprovalRefreshExhausted] = useState(false)

    useWebSocket({
        username: user?.user.username ?? undefined,
        autoConnect: true,
        onSumsubKycStatusUpdate: (newStatus) => {
            setLiveKycStatus(newStatus as SumsubKycStatus)
        },
    })

    // A returning user may be waiting on a check started elsewhere. Retry
    // stale/failed reads independently of the generic rail poller; never
    // overlap reads or carry them across accounts.
    useEffect(() => {
        setApprovalRefreshExhausted(false)
        if (!userId || isVerified || liveKycStatus !== 'APPROVED') return
        let cancelled = false
        let timer: ReturnType<typeof setTimeout> | undefined
        let attempt = 0
        const refresh = async () => {
            try {
                const profile = await fetchUser({ throwOnError: true })
                if (cancelled) return
                if (profile?.user.userId === userId && isIdentityVerified(profile.identityVerification)) return
            } catch {
                // Keep the processing state and retry rather than treating a failed read as a verdict.
            }
            if (cancelled) return
            const delay = APPROVAL_REFRESH_DELAYS_MS[attempt++]
            if (delay === undefined) setApprovalRefreshExhausted(true)
            else timer = setTimeout(() => void refresh(), delay)
        }
        void refresh()
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [userId, isVerified, liveKycStatus, fetchUser, approvalRefreshCycle])

    const onVerify = () => void identityCheck.start()
    const onContactSupport = () => setIsSupportModalOpen(true)

    const content = () => {
        if (!user) return <Loading variant="mascot" />
        if (isVerified) return children

        if (status === 'not_started') {
            return (
                <KycGateModal
                    visible
                    presentation="page"
                    source="send"
                    navTitle={tNav('send')}
                    onBack={onBack}
                    onClose={onBack}
                    onVerify={onVerify}
                    onContactSupport={onContactSupport}
                    verifyEntry={{}}
                />
            )
        }

        return (
            <PageStack>
                <NavHeader
                    title={tNav('send')}
                    onPrev={() => {
                        control.track('back', 'tap')
                        onBack()
                    }}
                />
                {status === 'processing' ? (
                    <KycProcessing submittedAt={identity.submittedAt} />
                ) : isRegionRestricted ? (
                    <KycRegionRestricted reviewedAt={identity.reviewedAt} />
                ) : status === 'failed' || isTerminalFailure ? (
                    <KycFailed
                        actionMessage={identity.actionMessage}
                        rejectLabels={identity.rejectLabels}
                        reviewedAt={identity.reviewedAt}
                        onRetry={onVerify}
                        isTerminal={isTerminalFailure}
                        onContactSupport={isTerminalFailure ? refusal.contactSupport : onContactSupport}
                        terminalMessage={
                            isTerminalFailure
                                ? tRoot(refusalLineKey(refusal.rejection, 'kyc.terminalDescription') as never)
                                : undefined
                        }
                        statusText={
                            isTerminalFailure && refusal.rejection.titleKey
                                ? tRoot(refusal.rejection.titleKey as never)
                                : undefined
                        }
                    />
                ) : (
                    <KycActionRequired
                        onResume={onVerify}
                        actionMessage={identity.actionMessage}
                        rejectLabels={identity.rejectLabels}
                        isEmailCollision={isEmailCollision}
                        onContactSupport={onContactSupport}
                        onLogOut={() => void logoutUser()}
                    />
                )}
                {approvalRefreshExhausted && liveKycStatus === 'APPROVED' && (
                    <Button
                        variant="secondary"
                        onClick={() => {
                            control.track('refresh', 'tap')
                            setApprovalRefreshCycle((cycle) => cycle + 1)
                        }}
                    >
                        {tCommon('retry')}
                    </Button>
                )}
            </PageStack>
        )
    }

    return (
        <>
            {content()}
            {identityCheck.modals}
        </>
    )
}
