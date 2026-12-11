import { useCallback } from 'react'
import { SumsubKycWrapper } from '@/components/Kyc/SumsubKycWrapper'
import { KycVerificationInProgressModal } from '@/components/Kyc/KycVerificationInProgressModal'
import { KycFailedModal } from '@/components/Kyc/modals/KycFailedModal'
import IframeWrapper, { type IframeCloseSource } from '@/components/Global/IframeWrapper'
import { type useSumsubKycFlow } from '@/hooks/useSumsubKycFlow'
import { KycControlFlowProvider, useKycControl } from '@/features/paperwork-verification/analytics'

interface SumsubKycModalsProps {
    flow: ReturnType<typeof useSumsubKycFlow>
}

/**
 * Shared modal rendering for active Sumsub actions (RFI / supplement / self-heal):
 * renders SumsubKycWrapper, KycVerificationInProgressModal, Bridge ToS IframeWrapper,
 * and terminal review modal.
 */
export const SumsubKycModals = ({ flow }: SumsubKycModalsProps) => {
    const controlFlow = flow.isProviderRequest ? 'kyc_provider_request' : 'kyc_legacy'
    const tos = useKycControl('tos', controlFlow)
    const { handleTosIframeClose } = flow
    const closeTosPage = useCallback(
        (source: IframeCloseSource = 'manual') => {
            if (source === 'manual') tos.track('tos_page', 'dismiss')
            return handleTosIframeClose(source)
        },
        [tos, handleTosIframeClose]
    )

    return (
        <KycControlFlowProvider value={controlFlow}>
            <SumsubKycWrapper
                visible={flow.showWrapper}
                accessToken={flow.accessToken}
                onClose={flow.handleSdkClose}
                onComplete={flow.handleSdkComplete}
                onSubmitted={flow.handleSdkSubmitted}
                onRefreshToken={flow.refreshToken}
            />

            <KycVerificationInProgressModal
                isOpen={flow.isModalOpen}
                onClose={flow.handleModalClose}
                phase={flow.modalPhase}
                isProviderRequest={flow.isProviderRequest}
                onAcceptTerms={flow.handleAcceptTerms}
                onStartSupplement={() => void flow.handleStartSupplement()}
                onSkipSupplement={flow.handleSkipSupplement}
                onContinue={flow.completeFlow}
                tosError={flow.tosError}
                isLoadingTos={flow.isLoadingTos}
                preparingTimedOut={flow.preparingTimedOut}
                preparingStage={flow.preparingStage}
                completionNotice={flow.completionNotice}
            />

            {flow.tosLink && <IframeWrapper src={flow.tosLink} visible={flow.showTosIframe} onClose={closeTosPage} />}

            {flow.showVerificationReview && (
                <KycFailedModal
                    visible
                    isTerminal
                    onClose={flow.dismissVerificationReview}
                    onRetry={flow.dismissVerificationReview}
                />
            )}
        </KycControlFlowProvider>
    )
}
