'use client'

import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Button } from '@/components/0_Bruddle/Button'
import { IconBubble } from '@/components/0_Bruddle/IconBubble'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import { ANALYTICS_EVENTS } from '@/constants/analytics.consts'
import { useKycControl, type KycControlFlow } from '@/features/paperwork-verification/analytics'

interface KycDegradedModalProps {
    visible: boolean
    onClose: () => void
    controlFlow?: KycControlFlow
}

/** Verification outage drawer: lets users request notification when KYC recovers without burning an attempt. */
export const KycDegradedModal = ({ visible, onClose, controlFlow = 'kyc_legacy' }: KycDegradedModalProps) => {
    const t = useTranslations('kyc')
    const tCommon = useTranslations('common')
    const control = useKycControl('outage', controlFlow)

    const dismiss = () => {
        control.track('initiate_kyc', 'dismiss')
        onClose()
    }

    return (
        <Drawer
            open={visible}
            onOpenChange={(isOpen) => {
                if (!isOpen) dismiss()
            }}
        >
            <DrawerContent>
                <div className="flex flex-col items-center gap-4 pt-1 pb-6 text-center">
                    <IconBubble icon="alert" color="yellow" />
                    <DrawerHeader className="w-full gap-2 p-0 text-center sm:text-center">
                        <DrawerTitle>{t('degraded.title')}</DrawerTitle>
                        <DrawerDescription>{t('degraded.description')}</DrawerDescription>
                    </DrawerHeader>
                    <Button
                        variant="primary"
                        shadowSize="4"
                        className="mt-2 w-full justify-center"
                        onClick={() => {
                            control.track('notify_me', 'tap')
                            posthog.capture(ANALYTICS_EVENTS.KYC_DEGRADED_NOTIFY_REQUESTED)
                            posthog.setPersonProperties({ kyc_down_notify_requested: true })
                            onClose()
                        }}
                    >
                        {t('degraded.notifyMe')}
                    </Button>
                    <div className="mt-2 flex justify-center">
                        <LinkButton
                            onClick={() => {
                                control.track('got_it', 'tap')
                                onClose()
                            }}
                        >
                            {tCommon('gotIt')}
                        </LinkButton>
                    </div>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
