'use client'

import Image from 'next/image'
import sparkle from '@/assets/illustrations/sparkle.svg'
import star from '@/assets/illustrations/star.svg'
import { ArtPiece } from '@/components/Setup/redesign/shell/ArtPiece'
import { CoinCharacter } from '@/components/Setup/redesign/shell/CoinCharacter'
import { MascotStage } from '@/components/Setup/redesign/shell/MascotStage'
import { useShellDevice } from '@/components/Setup/redesign/shell/useShellDevice'
import type { MascotPose } from '@/components/Global/PeanutMascot/PeanutMascot.types'

// [left, top, width, sparkle] in art-box px, as the Celebration places its stars
const STARS: [number, number, number, boolean][] = [
    [36, 250, 26, false],
    [342, 250, 20, false],
    [232, 108, 24, true],
    [44, 410, 16, false],
]

/**
 * The gate's hero, composed as the Celebration's: one approved peanut pose in the middle of the full stage, the
 * USD coin character beside it, the sign-up stars. No new art; code only places the pieces and plays their pop.
 * `asking` is the gate itself (the peanut points at the coin); `unlocked` is the moment after it (it cheers).
 */
export function KycGateArt({ scene }: { scene: 'asking' | 'unlocked' }) {
    const pose: MascotPose = scene === 'asking' ? 'pointing' : 'cheering'
    const sm = useShellDevice() === 'sm'
    // On small/short phones (320×568, smScale=0.6), lift the art within the scaled box (66px screen px)
    // so the mascot's feet clear the bottom-anchored heading while keeping 375×667 untouched.
    const transform = sm ? 'translateY(-110px)' : undefined
    return (
        <div className="absolute inset-0" style={{ transform }} data-testid="kyc-gate-art">
            <MascotStage pose={pose} left={25} top={146} width={340} zIndex={4} />
            <CoinCharacter
                coin="usd"
                left={scene === 'asking' ? 272 : 286}
                top={scene === 'asking' ? 200 : 330}
                size={104}
                rotate={12}
                entrance="pop"
                order={2}
                playAfterMs={900}
                zIndex={5}
            />
            {STARS.map(([left, top, width, isSparkle], i) => (
                <ArtPiece
                    key={`${left}-${top}`}
                    left={left}
                    top={top}
                    width={width}
                    rotate={isSparkle ? -20 : 0}
                    entrance="pop"
                    order={3 + i}
                    zIndex={7}
                    smHide
                >
                    <Image src={isSparkle ? sparkle : star} alt="" className="block h-auto w-full" />
                </ArtPiece>
            ))}
        </div>
    )
}
