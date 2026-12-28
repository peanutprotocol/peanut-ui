import { fitPx, wrapSize } from '../../format'
import type { CardSpec, Ground, HeadlineArt } from '../../types'
import { hasAccentedCapital } from '../../lockup'
import { Box, Card, COLORS, Img, Knerd, Pill, siteBand, Text, Wrap } from '../primitives'

type Spec = Extract<CardSpec, { t: 'headline' }>

/**
 * H1, H2, H3, H5, H9: chip, pre-label, Knerd kicker, line, art on the right.
 * Layout: build_all.py headline(), L142-147, and the art of the H1, H2, H3
 * and H5 tiles (L150-166). The kicker size arrives fitted (kinds/page.ts).
 */
export function HeadlineCard({ spec }: { spec: Spec }) {
    const size = spec.size
    const kickerTop = 170 + (hasAccentedCapital(spec.kicker) ? 0.1 * size : 0)
    const lineTop = kickerTop + 0.9 * size + 8
    return (
        <Card ground={COLORS[spec.ground]}>
            <Knerd word={spec.kicker} l={54} t={kickerTop} w={710} size={size} />
            {spec.art && <HeadlineArtLayer art={spec.art} ground={spec.ground} />}
            {siteBand(spec.footer)}
            {spec.chip ? (
                <Pill l={60} t={50}>
                    {spec.chip}
                </Pill>
            ) : null}
            {spec.pre ? (
                <Text
                    l={64}
                    t={126}
                    w={700}
                    size={fitPx('montserrat-800', spec.pre, 700, 48, -0.03)}
                    style={{ letterSpacing: '-0.03em', lineHeight: 0.95 }}
                >
                    {spec.pre}
                </Text>
            ) : null}
            {spec.line ? (
                <Wrap l={64} t={lineTop} w={690} size={lineSize(spec.line)} maxLines={3}>
                    {spec.line}
                </Wrap>
            ) : null}
        </Card>
    )
}

// plan 2.3 rule 7: up to 40 characters 44 px, up to 70 38 px, longer 34 px; at most 3 lines
function lineSize(line: string): number {
    const length = [...line].length
    const sizes = length <= 40 ? [44, 38, 34] : length <= 70 ? [38, 34] : [34]
    return wrapSize('montserrat-800', line, 690, sizes, 3)
}

// The mock places art per tile: H1 (pink country) and H2 (green send and
// receive) tilt the sticker differently; H9 (sky hub) draws its mascot in a
// narrower box than H5's single image.
const STICKER = {
    country: { l: 830, t: 120, w: 320, h: 320, rotate: 6 },
    send: { l: 830, t: 130, w: 320, h: 300, rotate: -4 },
} as const
const SINGLE = {
    feature: { l: 840, t: 110, w: 320, h: 380 },
    hub: { l: 850, t: 110, w: 300, h: 380 },
} as const

function HeadlineArtLayer({ art, ground }: { art: HeadlineArt; ground: Ground }) {
    switch (art.kind) {
        case 'sticker-flag': {
            const { rotate, ...box } = STICKER[ground === 'green' ? 'send' : 'country']
            return (
                <>
                    {art.sticker && <Img art={art.sticker} {...box} style={{ transform: `rotate(${rotate}deg)` }} />}
                    {art.flag && <Img art={art.flag} l={1010} t={60} w={130} h={130} />}
                </>
            )
        }
        case 'disc':
            // a white disc is a layout box (border, radius, hard shadow); the logo sits 36 px inside its border
            return (
                <>
                    <Box
                        l={860}
                        t={140}
                        w={280}
                        h={280}
                        style={{
                            background: COLORS.surface,
                            border: `3px solid ${COLORS.ink}`,
                            borderRadius: '50%',
                            boxShadow: `8px 8px 0 ${COLORS.ink}`,
                        }}
                    />
                    <Img art={art.logo} l={899} t={179} w={202} h={202} />
                </>
            )
        case 'single':
            return <Img art={art.art} {...SINGLE[ground === 'sky' ? 'hub' : 'feature']} />
    }
}
