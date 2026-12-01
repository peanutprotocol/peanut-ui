'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { Icon } from '@/components/Global/Icons/Icon'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { useKycControl } from '../analytics'
import type { ExitForNow } from '../exitForNow.types'
import { ExitForNowDrawer } from './ExitForNowDrawer'

/** The page's own close, top right: it asks "Exit for now?", then leaves the flow. It never closes a drawer. */
export function ExitButton({
    onExit,
    screenId,
    progressSaved,
}: {
    onExit: ExitForNow
    screenId?: string
    progressSaved?: boolean
}) {
    const t = useTranslations('kyc.paperworkVerification')
    const controls = useKycControl(screenId)
    const [open, setOpen] = useState(false)
    return (
        <>
            <Button
                variant="ghost"
                onClick={() => {
                    controls.track('exit', 'open')
                    setOpen(true)
                }}
                className={NAV_CIRCLE_BUTTON_CLASSES}
                aria-label={t('documentList.close')}
                data-testid="verify-id-exit"
            >
                <Icon name="cancel" size={20} />
            </Button>
            <ExitForNowDrawer
                open={open}
                onOpenChange={setOpen}
                onExit={onExit}
                screenId={screenId}
                progressSaved={progressSaved}
            />
        </>
    )
}
