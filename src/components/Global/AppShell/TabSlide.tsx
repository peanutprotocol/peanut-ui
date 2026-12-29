'use client'

import { Suspense, useRef, type ReactNode } from 'react'
import { RouteMotion } from './RouteMotion'

// The pill owns tab changes. Moving this column at the same time made both stutter.
export const TabSlide = ({ className, children }: { className?: string; children: ReactNode }) => {
    const target = useRef<HTMLDivElement>(null)
    return (
        <div ref={target} className={className}>
            <Suspense fallback={null}>
                <RouteMotion target={target} />
            </Suspense>
            {children}
        </div>
    )
}
