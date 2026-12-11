import { fitPx, knerdFit } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, Img, Knerd, Pill, Text } from '../primitives'

// the mock's kicker: 150 px in a box from y 44 (build_all.py CLA)
const KICKER_SIZE = 150
const KICKER_TOP = 44
const AMOUNT_SIZE = 92
const AMOUNT_TOP = 296
// the intro may run past the mock's 340 px box for a long name, but not into the card's right edge
const INTRO_MAX_W = 580

/** The kicker's size: the mock's 150 px, fitted to 600 px so it stays inside the chat square */
export const claimKickerSize = (kicker: string): number => knerdFit(kicker, 600, KICKER_SIZE)

/**
 * M3, an open send link. Layout: build_all.py CLA, L247-249. The kicker is
 * fitted to 600 px and centred (ruling 8) and keeps the mock's vertical centre
 * (the Knerd box is 1.02 x size); the amount is fitted to the mock's 340 px.
 */
export function ClaimCard({ spec }: { spec: Extract<CardSpec, { t: 'claim' }> }) {
    const kickerSize = claimKickerSize(spec.kicker)
    const amountSize = fitPx('montserrat-800', spec.amount, 340, AMOUNT_SIZE)
    const introSize = fitPx('montserrat-600', spec.intro, INTRO_MAX_W, 38)
    return (
        <Card ground={COLORS.yellow}>
            <Knerd
                word={spec.kicker}
                l={0}
                t={KICKER_TOP + 0.51 * (KICKER_SIZE - kickerSize)}
                w={1200}
                size={kickerSize}
                align="center"
            />
            <Img art="coin-usd-face" l={310} t={226} w={220} h={220} />
            <Img art="sparkle" l={150} t={70} w={76} h={76} />
            <Img art="star" l={980} t={70} w={96} h={96} />
            <Img art="sparkle" l={980} t={400} w={84} h={84} />
            <Text l={560} t={250} w={INTRO_MAX_W} size={introSize} weight={600}>
                {spec.intro}
            </Text>
            <Text l={560} t={AMOUNT_TOP + 0.55 * (AMOUNT_SIZE - amountSize)} w={340} size={amountSize}>
                {spec.amount}
            </Text>
            <Pill l={370} t={486} w={460} h={84} size={36}>
                {spec.cta}
            </Pill>
        </Card>
    )
}
