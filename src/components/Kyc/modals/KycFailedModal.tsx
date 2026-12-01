import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { KycFailedContent } from '../KycFailedContent'
import { isTerminalRejection } from '@/constants/sumsub-reject-labels.consts'
import { useIdentityRefusal } from '@/features/home/useIdentityRefusal'
import { useKycControl } from '@/features/paperwork-verification/analytics'
import { refusalLineKey } from '@/utils/identity-rejection.utils'

interface KycFailedModalProps {
    visible: boolean
    onClose: () => void
    onRetry: () => void
    isLoading?: boolean
    rejectLabels?: string[] | null
    rejectType?: 'RETRY' | 'FINAL' | null
    failureCount?: number
    /**
     * The caller already knows the rejection is terminal. Set it where the
     * three fields above are not available — a capability rail states
     * terminality through its verdict, not through Sumsub reject labels.
     */
    isTerminal?: boolean
}

// shown when user clicks a locked region while their kyc is rejected
export const KycFailedModal = ({
    visible,
    onClose,
    onRetry,
    isLoading,
    rejectLabels,
    rejectType,
    failureCount,
    isTerminal: forcedTerminal = false,
}: KycFailedModalProps) => {
    const { track } = useKycControl('kyc-status', 'kyc_status')
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    const tRoot = useTranslations()
    // a final decision reads the one rule: a duplicate is titled and explained as on every other screen
    const { rejection, contactSupport } = useIdentityRefusal()

    const isTerminal = useMemo(
        () => forcedTerminal || isTerminalRejection({ rejectType, failureCount, rejectLabels }),
        [forcedTerminal, rejectType, failureCount, rejectLabels]
    )

    return (
        <Drawer
            open={visible}
            onOpenChange={(isOpen) => {
                if (!isOpen) {
                    track('kyc_status', 'dismiss')
                    onClose()
                }
            }}
        >
            <DrawerContent>
                <div className="flex flex-col items-center pt-1 pb-6 text-center">
                    {/* the head owns the M/12 beneath it; everything after it
                        keeps the drawer's L/16 rhythm */}
                    <div className="mb-3 flex w-full flex-col items-center gap-4">
                        <IconBubble icon="alert" color="red" />
                        <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                            <DrawerTitle>
                                {!isTerminal
                                    ? t('failedTitleRetry')
                                    : rejection.titleKey
                                      ? tRoot(rejection.titleKey as never)
                                      : t('failedTitleTerminal')}
                            </DrawerTitle>
                            {!isTerminal && <DrawerDescription>{t('failedDescriptionRetry')}</DrawerDescription>}
                        </DrawerHeader>
                    </div>
                    <div className="flex w-full flex-col items-center gap-4">
                        <div className="w-full text-left">
                            <KycFailedContent
                                rejectLabels={rejectLabels}
                                isTerminal={isTerminal}
                                terminalMessage={tRoot(refusalLineKey(rejection, 'kyc.terminalDescription') as never)}
                            />
                        </div>
                        {isTerminal ? (
                            <Button
                                shadowSize="4"
                                className="w-full justify-center"
                                onClick={() => {
                                    track('support', 'tap')
                                    onClose()
                                    contactSupport()
                                }}
                            >
                                {tCommon('contactSupport')}
                            </Button>
                        ) : (
                            <Button
                                icon="retry"
                                shadowSize="4"
                                className="w-full justify-center"
                                disabled={isLoading}
                                onClick={() => {
                                    track('retry', 'tap')
                                    onRetry()
                                }}
                            >
                                {tCommon(isLoading ? 'loading' : 'tryAgain')}
                            </Button>
                        )}
                    </div>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
