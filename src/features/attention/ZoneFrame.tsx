import type { ReactNode } from 'react'

/**
 * A card drawn from saved data may be out of date ("Under review", "3 of 4 done"), so it stays inert
 * until the live answer confirms it: no tap acts or dismisses on old data. It updates in place.
 */
export function ZoneFrame({ label, confirmed, children }: { label: string; confirmed: boolean; children: ReactNode }) {
    return (
        <section
            aria-label={label}
            aria-busy={!confirmed || undefined}
            inert={!confirmed || undefined}
            data-testid="home-attention"
            className="flex flex-col gap-2"
        >
            {children}
        </section>
    )
}
