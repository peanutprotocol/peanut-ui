'use client'

import { Suspense, useContext, useRef, type ReactNode } from 'react'
import { HomeMotion } from './motion'
import { RouteMotion } from './RouteMotion'

// The pill owns tab changes. Moving this column at the same time made both stutter.
export const TabSlide = ({ className, children }: { className?: string; children: ReactNode }) => {
    // A public receipt shares this column without an authenticated app session.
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
