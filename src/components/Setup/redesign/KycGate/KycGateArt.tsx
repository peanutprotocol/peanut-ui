'use client'

import Image from 'next/image'
import sparkle from '@/assets/illustrations/sparkle.svg'
import star from '@/assets/illustrations/star.svg'
import { ArtPiece } from '@/components/Setup/redesign/shell/ArtPiece'
import { CoinCharacter } from '@/components/Setup/redesign/shell/CoinCharacter'

/**
 * The gate's hero: the approved USD coin character in the band's top right corner, with the sign-up sparkle and
 * star. No new art: the pieces and their pop entrance are the Celebration's. It hangs from the band's top, not
 * from the seam as the shell's art box does, so a band that shrinks to fit the panel never pushes the coin off
 * screen or into the headline.
 */
export function KycGateArt() {
    return (
        <div
            aria-hidden
            className="pointer-events-none absolute top-4 right-[var(--sr-gutter)] size-24 origin-top-right signup-sm:scale-75"
            data-testid="kyc-gate-art"
        >
            <CoinCharacter
                coin="usd"
                left={0}
                top={0}
                size={96}
                rotate={12}
                entrance="pop"
                order={1}
                playAfterMs={700}
            />
            <ArtPiece left={-22} top={10} width={20} rotate={-20} entrance="pop" order={2}>
                <Image src={sparkle} alt="" className="block h-auto w-full" />
            </ArtPiece>
            <ArtPiece left={84} top={98} width={16} entrance="pop" order={3} smHide>
                <Image src={star} alt="" className="block h-auto w-full" />
            </ArtPiece>
        </div>
    )
}
