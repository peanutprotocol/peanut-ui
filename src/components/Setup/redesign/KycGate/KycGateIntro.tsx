'use client'

import { useLayoutEffect } from 'react'
import { SetupShell } from '@/components/Setup/redesign/shell/SetupShell'
import { restoreNativeStatusBar } from '@/features/paperwork-verification/useInsetColor'
import { KycGateScreen, type KycGateScreenProps } from './KycGateScreen'

/**
 * The gate in a shell of its own, as VerifyStartIntro does for Verify start: after the Celebration at the end of
 * sign-up, and on /verify, where every start of the ID check lands while the gate applies.
 */
export function KycGateIntro(props: KycGateScreenProps) {
    // the shell paints the native status bar; a layout cleanup runs before the next screen paints its own
    useLayoutEffect(() => restoreNativeStatusBar, [])
    return (
        // the step sign-up shows Verify start on (FinalStep), so the gate runs as the same screen
        <SetupShell screenId="advantage-control">
            <KycGateScreen {...props} />
        </SetupShell>
    )
}
