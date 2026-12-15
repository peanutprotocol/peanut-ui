'use client'

import { type ReactNode, useLayoutEffect } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/0_Bruddle/Button'
import { NAV_CIRCLE_BUTTON_CLASSES } from '@/components/Global/NavHeader/navHeader.consts'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import { restoreNativeStatusBar } from '@/features/paperwork-verification/useInsetColor'

/**
 * A gate screen in a shell of its own, as VerifyStartIntro does for Verify start: after the Celebration at the
 * end of sign-up, and on /verify, where every start of the ID check lands while the gate applies.
 * When `onClose` is supplied, the top bar renders a close button back to Home without bypassing the gate.
 */
export function KycGateIntro({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
    const tCommon = useTranslations('common')
    // the shell paints the native status bar; a layout cleanup runs before the next screen paints its own
    useLayoutEffect(() => restoreNativeStatusBar, [])
    const closeButton = onClose ? (
        <Button
            variant="ghost"
            onClick={onClose}
            aria-label={tCommon('close')}
            data-testid="kyc-gate-close"
            className={NAV_CIRCLE_BUTTON_CLASSES}
            icon="cancel"
            iconSize={20}
        />
    ) : undefined
    // the step sign-up shows Verify start on (FinalStep), so the gate runs as the same screen
    return (
        <SetupShell screenId="advantage-control" close={closeButton}>
            {children}
        </SetupShell>
    )
}
