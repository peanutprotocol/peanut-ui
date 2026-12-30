'use client'

import { useId } from 'react'
import { Card } from '@/components/0_Bruddle/Card'
import { DataRowInfoButton } from '@/components/0_Bruddle/DataRowInfoButton'
import { Tooltip } from '@/components/Tooltip'

interface FeesSectionProps {
    title: string
    /** what the rows leave out, one tap away behind the info icon */
    info: string
    children: React.ReactNode
}

/** One titled table of the Fees tab. */
export function FeesSection({ title, info, children }: FeesSectionProps) {
    const tooltipId = useId()
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 px-0.5">
                <h2 className="text-label-l text-foreground-primary">{title}</h2>
                <Tooltip content={info} id={tooltipId} className="flex">
                    <DataRowInfoButton tooltipId={tooltipId} />
                </Tooltip>
            </div>
            <Card className="divide-y divide-dashed divide-border-default px-4">{children}</Card>
        </div>
    )
}
