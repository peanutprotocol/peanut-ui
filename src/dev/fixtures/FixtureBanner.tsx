'use client'

// Every API answer on this tab is faked while a fixture is active, but a
// logged-in user who opens a ?__fixture= link keeps their real session cookie
// — without this strip there is no visible difference between fixture data and
// their real account.

import { useEffect, useState } from 'react'
import { LinkButton } from '@/components/0_Bruddle/LinkButton'
import { MotionLiveControls } from './MotionLiveControls'
import { MotionPicker } from '@/components/Global/AppShell/MotionPicker'
import { Callout } from '@/components/0_Bruddle/Callout'
import { DEV_TOOLS_ENABLED } from '@/constants/dev-tools.consts'
import { FIXTURE_PARAM, peekActiveFixture } from '@/dev/fixtures/active'

export function FixtureBanner() {
    // read after mount: peekActiveFixture is window-only, so rendering from it
    // during SSR/hydration would mismatch.
    const [name, setName] = useState<string | null>()
    useEffect(() => {
        if ((window as Window & { __screenCapture?: boolean }).__screenCapture) return
        if (DEV_TOOLS_ENABLED) setName(peekActiveFixture())
    }, [])
    if (name === undefined) return null
    if (!name)
        return process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview' ? (
            <div className="flex justify-center py-1">
                <MotionPicker />
            </div>
        ) : null
    const exit = () => {
        window.location.href = `?${FIXTURE_PARAM}=off`
    }
    if (name.startsWith('motion-')) {
        return (
            <div
                data-fixture-banner=""
                data-testid="fixture-banner"
                className={
                    name === 'motion-live'
                        ? 'mx-auto flex flex-wrap items-center justify-center gap-x-2 rounded-sm bg-background-badge-attention px-2 pt-1'
                        : 'mx-auto flex items-center gap-2 rounded-full bg-background-badge-attention px-2'
                }
            >
                <span className="text-label-l">Simulated</span>
                <MotionPicker />
                <LinkButton onClick={exit}>Exit demo</LinkButton>
                {name === 'motion-live' && <MotionLiveControls />}
            </div>
        )
    }

    return (
        <Callout
            data-fixture-banner=""
            data-testid="fixture-banner"
            priority="attention"
            title={`Fixture: ${name}`}
            className="fixed right-4 bottom-[calc(var(--safe-bottom)_+_1rem)] left-4 z-50 mx-auto max-w-xl"
            ctas={[{ label: 'Exit fixture', onClick: exit }]}
        >
            API responses on this page are simulated.
            {process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview' && <MotionPicker />}
        </Callout>
    )
}
