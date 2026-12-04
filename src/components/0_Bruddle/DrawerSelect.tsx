'use client'

import { useEffect, useRef, useState } from 'react'
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from '@/components/Global/Drawer'
import { SelectList } from './SelectList'
import { type SelectOption } from './SelectList.types'

interface DrawerSelectProps<T extends string> {
    /** The drawer heading. */
    title: string
    /** The control that opens the drawer, usually a Button with a chevron-down. */
    trigger: React.ReactElement
    options: SelectOption<T>[]
    /** The chosen value; null when nothing is chosen yet. */
    value: T | null
    /** The drawer closes after this resolves, so an async choice (a locale) lands first. */
    onChange: (value: T) => void | Promise<void>
    /** Optional controlled open state; omit for trigger-only uncontrolled use. */
    open?: boolean
    onOpenChange?: (open: boolean) => void
    onOpen?: () => void
    /** Closed without a choice. */
    onDismiss?: () => void
}

/**
 * A select whose options open in a bottom drawer instead of a dropdown list
 * (code-only, TASK-23678: sign-up built this twice, for the "Choose" pickers and
 * the language picker). The caller owns the trigger, so it can be a compact
 * inline Button inside a sentence or a ghost Button in a header. The rows are a
 * SelectList, so the chosen row follows the selected-row rule.
 */
export function DrawerSelect<T extends string>({
    title,
    trigger,
    options,
    value,
    onChange,
    open: controlledOpen,
    onOpenChange,
    onOpen,
    onDismiss,
}: DrawerSelectProps<T>) {
    const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
    const isOpen = controlledOpen ?? uncontrolledOpen
    const setOpen = (next: boolean) => {
        if (controlledOpen === undefined) setUncontrolledOpen(next)
        onOpenChange?.(next)
    }
    const onOpenRef = useRef(onOpen)
    onOpenRef.current = onOpen
    const wasOpenRef = useRef(false)
    useEffect(() => {
        if (isOpen && !wasOpenRef.current) onOpenRef.current?.()
        wasOpenRef.current = isOpen
    }, [isOpen])
    const choose = async (next: T) => {
        // close even if an async choice fails (a locale that will not load), so
        // the drawer never sticks open; the rejection still reaches error tracking
        try {
            await onChange(next)
        } finally {
            setOpen(false)
        }
    }
    return (
        <Drawer
            open={isOpen}
            onOpenChange={(next) => {
                setOpen(next)
                if (!next) onDismiss?.()
            }}
            shouldScaleBackground={false}
        >
            <DrawerTrigger asChild>{trigger}</DrawerTrigger>
            <DrawerContent>
                <div className="flex flex-col gap-4 pb-4">
                    <DrawerTitle>{title}</DrawerTitle>
                    <SelectList options={options} value={value} onSelect={(next) => void choose(next)} />
                </div>
            </DrawerContent>
        </Drawer>
    )
}
