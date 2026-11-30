'use client'

import { useRef, useState } from 'react'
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
    /** a promise when the exit waits (a save on its way): Exit shows it loading until then, and closing the
     * drawer meanwhile aborts `cancelled`, so the user stays */
    onExit: (cancelled?: AbortSignal) => void | Promise<void>
    /** the analytics id of the screen; inside a question screen its provider gives it */
    screenId?: string
    /** false where leaving drops this screen's answers (the setup prelude saves only at its end) */
    progressSaved?: boolean
}) {
    const tWrapper = useTranslations('kyc.wrapper')
    const tCommon = useTranslations('common')
    const controls = useKycControl(screenId)
    const [leaving, setLeaving] = useState(false)
    const pending = useRef<AbortController | null>(null)
    // Continue, a tap outside, a swipe or Back: the user stays, and an exit still waiting is called off
    const close = () => {
        pending.current?.abort()
        pending.current = null
        setLeaving(false)
        onOpenChange(false)
    }
    return (
        <Drawer
            open={open}
            onOpenChange={(next) => {
                if (next) return onOpenChange(true)
                controls.track('exit', 'dismiss')
                close()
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
                            close()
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
                            if (pending.current) return
                            controls.track('exit_confirm', 'tap')
                            const controller = new AbortController()
                            const waiting = onExit(controller.signal)
                            if (!waiting) return onOpenChange(false)
                            pending.current = controller
                            setLeaving(true)
                            void waiting.finally(() => {
                                if (pending.current !== controller) return
                                pending.current = null
                                setLeaving(false)
                                onOpenChange(false)
                            })
                        }}
                        disabled={leaving}
                        loading={leaving}
                        data-testid="verify-id-exit-confirm"
                    >
                        {tWrapper('exit')}
                    </Button>
                </div>
            </DrawerContent>
        </Drawer>
    )
}
