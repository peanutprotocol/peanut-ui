'use client'

import { DrawerHeader, DrawerTitle } from '@/components/Global/Drawer'
import type { StatusWord } from '@/features/kyc-features/report'
import { StatusPill } from '@/features/kyc-features/StatusPill'

/** A verification drawer's title row: the name of what it is about, and its one pill. */
export function DrawerStatusHeader({ title, word }: { title: string; word: StatusWord | null }) {
    return (
        <DrawerHeader className="flex flex-row items-center justify-between gap-2 p-0 text-left">
            <DrawerTitle>{title}</DrawerTitle>
            <StatusPill word={word} />
        </DrawerHeader>
    )
}
