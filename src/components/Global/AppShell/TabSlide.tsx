'use client'

import { Suspense, useContext, useRef, type ReactNode } from 'react'
import { HomeMotion } from './motion'
import { RouteMotion } from './RouteMotion'

// The pill owns tab changes. Moving this column at the same time made both stutter.
export const TabSlide = ({ className, children }: { className?: string; children: ReactNode }) => {
    // Public receipts and recipient pages share the column without the signed-in layout.
    const inApp = useContext(HomeMotion)
    const target = useRef<HTMLDivElement>(null)
    return (
        <div ref={target} className={className}>
            {inApp && (
                <Suspense fallback={null}>
                    <RouteMotion target={target} />
                </Suspense>
            )}
            {children}
        </div>
    )
}
