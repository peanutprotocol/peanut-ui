import { KycActionRequired } from './states/KycActionRequired'
import { KycCompleted } from './states/KycCompleted'
import { KycFailed } from './states/KycFailed'
import { KycRegionRestricted } from './states/KycRegionRestricted'
import { KycProcessing } from './states/KycProcessing'
import { Drawer, DrawerContent } from '../Global/Drawer'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { isPaperworkVerificationIdentity } from '@/app/actions/kyc-workflow'
import { paperworkVerificationRestartPath } from '@/features/paperwork-verification/paperworkVerificationEntry'
import { useIdentityVerification } from '@/hooks/useIdentityVerification'
import { useTranslations } from 'next-intl'
import { useModalsContext } from '@/context/ModalsContext'
import { useAuth } from '@/context/authContext'
import { buildSupportCaseMessage, SUPPORT_CASE_MESSAGE_KEYS } from '@/utils/contact-support.utils'
import { supportCaseOf } from '@/utils/capability-gate'
import { profileIdentityRejection, rejectionSupportMessage } from '@/utils/identity-rejection.utils'
import { useKycControl } from '@/features/paperwork-verification/analytics'

interface KycStatusDrawerProps {
    isOpen: boolean
    onClose: () => void
    /** Optional lifecycle callback kept for drawer host symmetry. */
    onKeepMounted?: (keep: boolean) => void
}

// Determines which identity-verification state to show inside the drawer from
// the provider-agnostic identityVerification read-model. Resuming or retrying
// routes through Smart Paperwork Verification (/verify or /verify?step=id&restart=1).
export const KycStatusDrawer = ({ isOpen, onClose, onKeepMounted }: KycStatusDrawerProps) => {
    const { identity, status, isRegionRestricted, isTerminalFailure, isEmailCollision, needsDocumentRestart } =
        useIdentityVerification()
    const { logoutUser, user } = useAuth()
    const t = useTranslations('kyc')
    const tRoot = useTranslations()
    const { setIsSupportModalOpen, openSupportWithMessage } = useModalsContext()
    const control = useKycControl('kyc-status', 'kyc_status')

    const supportCase = isEmailCollision ? 'duplicate-account' : supportCaseOf(identity.reason?.code)
    const rejection =
        !isEmailCollision && (status === 'failed' || isTerminalFailure) ? profileIdentityRejection(identity) : null
    const rejectionMessage = rejection ? tRoot(rejection.descriptionKey as never) : undefined
    const rejectionTitle = rejection?.titleKey ? tRoot(rejection.titleKey as never) : undefined
    const contactSupport = () =>
        rejection?.support
            ? openSupportWithMessage(
                  rejectionSupportMessage(
                      rejection.support,
                      tRoot(rejection.support.messageKey as never),
                      identity.reason,
                      user?.user?.userId
                  )
              )
            : supportCase
              ? openSupportWithMessage(
                    buildSupportCaseMessage(supportCase, t(SUPPORT_CASE_MESSAGE_KEYS[supportCase]), identity.reason)
                )
              : setIsSupportModalOpen(true)

    const router = useRouter()

    // A Smart Paperwork Verification identity shows its status on the /verify
    // timeline instead. This drawer opens only once that is ruled out, so the
    // two never follow each other.
    const handoffRef = useRef({ onClose, router })
    handoffRef.current = { onClose, router }
    const checksTimeline = isOpen && !!user?.user?.userId && status !== 'not_started'
    const [timelineChecked, setTimelineChecked] = useState(false)
    useEffect(() => {
        if (!checksTimeline) {
            setTimelineChecked(false)
            return
        }
        if (user?.identityVerification?.oneShot) {
            handoffRef.current.onClose()
            handoffRef.current.router.push('/verify')
            return
        }
        let cancelled = false
        void isPaperworkVerificationIdentity()
            .catch(() => false)
            .then((onTimeline) => {
                if (cancelled) return
                if (!onTimeline) return setTimelineChecked(true)
                handoffRef.current.onClose()
                handoffRef.current.router.push('/verify')
            })
        return () => {
            cancelled = true
        }
    }, [checksTimeline, user?.user?.userId, user?.identityVerification?.oneShot, status])

    const resumeKyc = useCallback(() => {
        onKeepMounted?.(false)
        onClose()
        router.push(needsDocumentRestart ? paperworkVerificationRestartPath() : '/verify')
    }, [onKeepMounted, onClose, router, needsDocumentRestart])

    const renderContent = () => {
        switch (status) {
            case 'processing':
                return <KycProcessing submittedAt={identity.submittedAt} />
            case 'verified':
                return <KycCompleted reviewedAt={identity.reviewedAt} />
            case 'action_required':
                // A FINAL rejection stored as action_required is a decision:
                // "Resubmit" cannot pass it, so it gets the failed view.
                if (isTerminalFailure) {
                    return (
                        <KycFailed
                            actionMessage={identity.actionMessage}
                            rejectLabels={identity.rejectLabels}
                            reviewedAt={identity.reviewedAt}
                            onRetry={resumeKyc}
                            isTerminal
                            onContactSupport={contactSupport}
                            terminalMessage={rejectionMessage}
                            statusText={rejectionTitle}
                        />
                    )
                }
                return (
                    <KycActionRequired
                        onResume={resumeKyc}
                        actionMessage={identity.actionMessage}
                        rejectLabels={identity.rejectLabels}
                        isEmailCollision={isEmailCollision}
                        onContactSupport={contactSupport}
                        onLogOut={() => {
                            onClose()
                            void logoutUser()
                        }}
                    />
                )
            case 'failed':
                if (isRegionRestricted) {
                    return <KycRegionRestricted reviewedAt={identity.reviewedAt} onNavigate={onClose} />
                }
                return (
                    <KycFailed
                        actionMessage={identity.actionMessage}
                        rejectLabels={identity.rejectLabels}
                        reviewedAt={identity.reviewedAt}
                        onRetry={resumeKyc}
                        isTerminal={isTerminalFailure}
                        onContactSupport={contactSupport}
                        terminalMessage={isTerminalFailure ? rejectionMessage : undefined}
                        statusText={isTerminalFailure ? rejectionTitle : undefined}
                    />
                )
            default:
                return null
        }
    }

    if (status === 'not_started' || user?.identityVerification?.oneShot) {
        return null
    }

    return (
        <Drawer
            open={isOpen && !user?.identityVerification?.oneShot && (!checksTimeline || timelineChecked)}
            onOpenChange={(open) => {
                if (!open) control.track('kyc_status', 'dismiss')
                onClose()
            }}
        >
            <DrawerContent accessibleTitle={t('statusDrawerTitle')} className="pt-4" scrollAreaClassName="pb-12">
                {renderContent()}
            </DrawerContent>
        </Drawer>
    )
}
