'use client'

import type { ReactNode } from 'react'
import { SetupScreen } from '@/components/Setup/redesign/shell/SetupScreen'
import type { SetupFooterSecondary, SetupGround } from '@/components/Setup/redesign/shell/shell.types'
import { KycGateArt } from './KycGateArt'

/**
 * The gate's full splash, the Celebration's composition on another ground: the art on the full stage, a big
 * centred headline, a short body and one line that says what the ask is, then a white button (the band's own
 * CTA) and one link. The gate (sky) and the moment after it (pink) share it.
 */
export function KycGateSplash({
    ground,
    scene,
    state,
    title,
    body,
    line,
    primary,
    secondary,
    link,
}: {
    ground: SetupGround
    scene: 'asking' | 'unlocked'
    /** the state shown, for tests and captures */
    state: string
    title: string
    body: string
    /** what the ask is, in one line */
    line: string
    primary: { label: string; loading?: boolean; disabled?: boolean; onClick: () => void; testId: string }
    /** a second way to do it, under the first; the footer then has no room for `link` */
    secondary?: SetupFooterSecondary
    link?: ReactNode
}) {
    return (
        <SetupScreen
            ground={ground}
            stage="full"
            artTop={104}
            smScale={0.6}
            artBesideTitle
            chrome={{ back: false, dots: false, lang: false }}
            art={<KycGateArt scene={scene} />}
            footer={{
                primary: { ...primary, variant: secondary ? undefined : 'secondary' },
                ...(secondary ? { secondary } : link ? { slot: link } : {}),
            }}
            state={state}
            testId="kyc-gate"
            stageCopy={
                // anchored 16 px above the footer, so a longer body grows upward, as the Celebration's copy does
                <div className="pointer-events-none absolute inset-x-[var(--sr-gutter)] bottom-[calc(100%-var(--sr-footer-top,100%)+1rem)] flex flex-col items-center text-center">
                    <h1 className="text-heading-l text-balance signup-sm:text-heading-s">{title}</h1>
                    <p className="mt-4 text-body-m leading-[1.625rem] text-balance text-foreground-primary signup-sm:mt-2 signup-sm:text-body-s signup-sm:leading-5">
                        {body}
                    </p>
                    <p className="mt-3 text-body-m-semibold text-foreground-primary signup-sm:mt-2 signup-sm:text-body-s-semibold">
                        {line}
                    </p>
                </div>
            }
        />
    )
}
