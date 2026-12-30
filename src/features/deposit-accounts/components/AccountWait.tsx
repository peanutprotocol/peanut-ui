'use client'

import { Button } from '@/components/0_Bruddle/Button'
import { PageStack } from '@/components/0_Bruddle/PageStack'
import EmptyState from '@/components/Global/EmptyStates/EmptyState'

const BUBBLE = { clock: 'yellow', alert: 'yellow', info: 'gray' } as const

/** Where an account or its payment stands while its owner has nothing to fill in, and the one way on, if any. */
export function AccountWait({
    icon,
    title,
    body,
    cta,
}: {
    /** a wait, something to ask support about, or a plain result */
    icon: keyof typeof BUBBLE
    title: string
    body: string
    cta?: { label: string; onClick: () => void }
}) {
    return (
        <PageStack.Center data-testid="account-wait">
            <EmptyState icon={icon} iconColor={BUBBLE[icon]} title={title} description={body} />
            {cta && (
                <Button variant="primary" className="w-full" onClick={cta.onClick}>
                    {cta.label}
                </Button>
            )}
        </PageStack.Center>
    )
}
