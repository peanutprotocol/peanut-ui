'use client'

import CenteredStatusCard from '@/components/Global/EmptyStates/CenteredStatusCard'
import { useAppTranslations } from '@/i18n/app/useAppTranslations'
import { Card } from '@/components/0_Bruddle/Card'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { Icon, type IconName } from '@/components/Global/Icons/Icon'
import { useModalsContext } from '@/context/ModalsContext'
import { SumsubKycModals } from '@/components/Kyc/SumsubKycModals'
import { useIdentityRefusal } from '@/features/home/useIdentityRefusal'
import { useVerificationDrawer } from '@/features/verification/verificationDrawerParams'
import { refusalLineKey } from '@/utils/identity-rejection.utils'
import { useTranslations } from 'next-intl'
import { useQrPayFlow } from '../QrPayFlowContext'

/**
 * The three dead-end cards: provider maintenance, a failed scan init, and a
 * dynamic QR whose merchant never entered an amount.
 */
export function QrPayBlockedView() {
    const t = useAppTranslations('qrPay')
    const tCommon = useAppTranslations('common')
    const tRoot = useTranslations()
    const tLimits = useTranslations('limits')
    const { openLimitIncrease } = useVerificationDrawer()
    const {
        view,
        paymentMethodName,
        errorInitiatingPayment,
        initErrorNeedsSupport,
        initErrorKycStep,
        fundOriginLimitIncrease,
        gate,
        onBack,
        retryOrderNotReady,
    } = useQrPayFlow()
    const { setIsSupportModalOpen } = useModalsContext()
    // a final ID decision reads the one rule: a duplicate is explained, and support prefilled, as on every screen
    const refusal = useIdentityRefusal()

    const supportLink = (onClick = () => setIsSupportModalOpen(true)) => (
        <button
            onClick={onClick}
            className="flex w-full items-center justify-center gap-2 text-body-s text-foreground-secondary transition-colors hover:text-black active:text-black"
        >
            <Icon name="peanut-support" size={16} className="text-foreground-secondary" />
            {t('havingTrouble')}
        </button>
    )

    // Offer support only for refusals that direct the user there.
    if (view === 'INIT_ERROR') {
        // A refusal for identity starts the verification from here only where it
        // can change the answer (qrKycRefusalStep); otherwise support is the way out.
        const refused = initErrorKycStep === 'refused'
        const canVerify = initErrorKycStep === 'verify'
        const isVerificationClosed = initErrorKycStep === 'closed'
        // a final QR-start refusal on a final ID decision keeps the prefilled support entry
        const offersRefusalSupport = isVerificationClosed || (refused && gate.isTerminalFailure)
        const needsAccountSupport = initErrorKycStep === 'support'
        const canIncreaseLimit =
            !!fundOriginLimitIncrease?.canRequestLimitIncrease && !canVerify && !needsAccountSupport
        return (
            <PageStack>
                <PageStack.Center className="gap-4">
                    <CenteredStatusCard
                        title={tCommon('qrPaymentCouldNotStart')}
                        description={
                            refused
                                ? (gate.sumsubFlow.error ?? t('kyc.blockedDescription'))
                                : isVerificationClosed
                                  ? tRoot(refusalLineKey(refusal.rejection, 'kyc.terminalDescription') as never)
                                  : needsAccountSupport
                                    ? t('kyc.verifiedSetupDescription')
                                    : errorInitiatingPayment || t('errors.genericQrDetails')
                        }
                    >
                        {canVerify ? (
                            <Button
                                onClick={() => gate.startVerification()}
                                loading={gate.sumsubFlow.isLoading}
                                disabled={gate.sumsubFlow.isQrUnlockBlocked}
                                variant="primary"
                                icon="check-circle"
                            >
                                {t('kyc.unlockCta')}
                            </Button>
                        ) : null}
                        {canIncreaseLimit ? (
                            <Button
                                onClick={() =>
                                    void openLimitIncrease(fundOriginLimitIncrease?.geo ?? 'AR', 'uif_block')
                                }
                                variant="primary"
                                data-testid="qr-pay-blocked-increase-limits-cta"
                            >
                                {tLimits('increase.cta')}
                            </Button>
                        ) : null}
                        {needsAccountSupport ? (
                            <Button onClick={() => setIsSupportModalOpen(true)} variant="primary">
                                {tCommon('contactSupport')}
                            </Button>
                        ) : null}
                        <Button
                            onClick={onBack}
                            variant={canVerify || needsAccountSupport || canIncreaseLimit ? 'secondary' : 'primary'}
                        >
                            {t('maintenance.goBack')}
                        </Button>
                    </CenteredStatusCard>
                    {offersRefusalSupport
                        ? supportLink(refusal.contactSupport)
                        : initErrorNeedsSupport
                          ? supportLink()
                          : null}
                </PageStack.Center>
                {/* kept through the flip to support: a verification that just passed must close its own modals */}
                {canVerify || needsAccountSupport ? <SumsubKycModals flow={gate.sumsubFlow} /> : null}
            </PageStack>
        )
    }

    const isMaintenance = view === 'MAINTENANCE'
    const icon: IconName = isMaintenance ? 'alert' : 'qr-code'
    const title = isMaintenance ? t('maintenance.title') : t('orderNotReady.title')
    const description = isMaintenance
        ? t('maintenance.description', { method: paymentMethodName })
        : t('orderNotReady.description')

    return (
        <PageStack>
            <PageStack.Center className="gap-4">
                <Card className="w-full items-center gap-2 p-4 text-center">
                    <IconBubble icon={icon} color="yellow" size="m" />
                    <span className="text-heading-card">{title}</span>
                    <p
                        className={
                            isMaintenance
                                ? 'font-normal text-foreground-secondary'
                                : 'max-w-52 font-normal text-foreground-secondary'
                        }
                    >
                        {description}
                    </p>
                </Card>
                {isMaintenance ? (
                    <Button onClick={onBack} variant="primary" shadowSize="4">
                        {t('maintenance.goBack')}
                    </Button>
                ) : (
                    <Button onClick={retryOrderNotReady} variant="primary" shadowSize="4">
                        {t('orderNotReady.cta')}
                    </Button>
                )}
                {supportLink()}
            </PageStack.Center>
        </PageStack>
    )
}
