'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/Global/Drawer'
import { useKycControl } from '../analytics'

/** "Exit for now?" behind the page's close (ExitButton): Continue stays on the step, Exit leaves the flow. */
export function ExitForNowDrawer({
    open,
    onOpenChange,
    onExit,
    screenId,
    progressSaved = true,
}: {
    open: boolean
    onOpenChange: (open: boolean) => void
    onExit: () => void
    /** the analytics id of the screen; inside a question screen its provider gives it */
    screenId?: string
    /** false where leaving drops this screen's answers (the setup prelude saves only at its end) */
    progressSaved?: boolean
}) {
    const tWrapper = useTranslations('kyc.wrapper')
    const tCommon = useTranslations('common')
    const controls = useKycControl(screenId)
    return (
        <Drawer
            open={open}
            onOpenChange={(next) => {
                if (!next) controls.track('exit', 'dismiss')
                onOpenChange(next)
            }}
        >
            <DrawerContent>
                <div className="flex flex-col gap-4 pb-4" data-testid="verify-id-exit-drawer">
                    <DrawerTitle>{tWrapper('exitForNowTitle')}</DrawerTitle>
                    <p className="text-body-s text-foreground-secondary">
                        {tWrapper(progressSaved ? 'exitForNowDescription' : 'exitForNowUnsavedDescription')}
                    </p>
                    <Button
                        shadowSize="4"
                        className="w-full"
                        onClick={() => {
                            controls.track('exit_verify_now', 'tap')
                            onOpenChange(false)
                        }}
                        data-testid="verify-id-exit-stay"
                    >
                        {tCommon('continue')}
                    </Button>
                    <Button
                        variant="secondary"
                        shadowSize="4"
                        className="w-full"
                        onClick={() => {
                            controls.track('exit_confirm', 'tap')
                            onOpenChange(false)
                            onExit()
                        }}
                        data-testid="verify-id-exit-confirm"
                    >
                        {tWrapper('exit')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
