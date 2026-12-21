'use client'

import { Icon } from '@/components/Global/Icons/Icon'
import { type ComponentProps } from 'react'

/**
 * The control in the value slot of a request form row ("Request in",
 * "Split between"): the choice in bold, then a chevron. Both rows share it so
 * they read as one form. The picker clones it as its trigger, so the props,
 * ref included, reach the button.
 */
export function RequestRowTrigger({ children, ...props }: ComponentProps<'button'>) {
    return (
        <button
            type="button"
            {...props}
            className="flex min-h-11 items-center gap-2 text-body-m-semibold text-foreground-primary focus-visible:outline-[3px] focus-visible:outline-action-focus disabled:text-foreground-secondary"
        >
            {children}
            <Icon name="chevron-down" className="text-foreground-secondary" size={16} />
        </button>
    )
}
