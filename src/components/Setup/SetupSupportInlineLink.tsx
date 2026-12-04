'use client'

import type { ReactNode } from 'react'
import type { useSetupSupportClick } from '@/components/Setup/useSetupSupportClick'
import { twMerge } from '@/utils/tw'

const INLINE_LINK_CLASSES = 'relative underline after:absolute after:inset-x-0 after:-inset-y-3.5'

/**
 * The inline "Contact support" link inside a setup sentence. With ModalsContext mounted it is a
 * plain button: an `a[target=_blank]` would also trip useNativeAppLinks' capture listener on
 * native and open the browser on top of the in-app SupportDrawer.
 */
export function SetupSupportInlineLink({
    supportLink,
    className,
    children,
}: {
    supportLink: ReturnType<typeof useSetupSupportClick>
    className?: string
    children: ReactNode
}) {
    const classes = twMerge(INLINE_LINK_CLASSES, className)
    if (!supportLink.href) {
        return (
            <button type="button" onClick={supportLink.onClick} className={classes}>
                {children}
            </button>
        )
    }
    return (
        <a
            href={supportLink.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={supportLink.onClick}
            className={classes}
        >
            {children}
        </a>
    )
}
