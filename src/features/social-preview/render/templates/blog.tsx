import { fitPx, knerdFit, knerdSafe } from '../../format'
import { KICKER_MAX_PX, KICKER_WIDTH } from '../../kinds/blog'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, Img, Knerd, Pill, Text, whiteLogo, Wrap } from '../primitives'

type BlogSpec = Extract<CardSpec, { t: 'blog' }>

// the kicker tilts -3° around its left edge
const TILT = { transform: 'rotate(-3deg)', transformOrigin: '0 50%' }
const FOOTER_TOP = 534

/** A kicker Knerd cannot draw (a missing glyph) is set in Montserrat 800 at 0.62 x the Knerd size. */
function Kicker({ word, size }: { word: string; size: number }) {
    if (knerdSafe(word)) return <Knerd word={word} l={52} t={124} w={780} size={size} style={TILT} />
    const fallback = Math.min(Math.floor(0.62 * size), fitPx('montserrat-800', word, KICKER_WIDTH, KICKER_MAX_PX))
    return (
        <Text l={52} t={124 + (0.9 * size - fallback) / 2} w={780} size={fallback} style={TILT}>
            {word}
        </Text>
    )
}

/**
 * B-A, every blog post (ruling 3). Layout: build_all.py blog_a() L191-197 and
 * art_block() L188-190. Without a kicker the title moves up to top 124 at 64 px.
 */
export function BlogCard({ spec }: { spec: BlogSpec }) {
    const size = spec.kicker ? knerdFit(spec.kicker, KICKER_WIDTH, KICKER_MAX_PX) : 0
    const titleTop = spec.kicker ? 124 + 0.9 * size + 8 : 124
    const titleSize = !spec.kicker ? 64 : [...spec.title].length <= 40 ? 50 : 42
    return (
        <Card ground={COLORS[spec.ground]}>
            <Pill l={60} t={40} w={110} h={50} size={24}>
                {spec.chip}
            </Pill>
            {spec.kicker && <Kicker word={spec.kicker} size={size} />}
            <Wrap l={64} t={titleTop} w={730} h={FOOTER_TOP - 12 - titleTop} size={titleSize}>
                {spec.title}
            </Wrap>
            <Img art={spec.art} l={830} t={70} w={340} h={340} style={{ transform: 'rotate(8deg)' }} />
            <Img art="sparkle" l={800} t={60} w={70} h={70} />
            <Img art="star" l={1110} t={340} w={86} h={86} />
            <Box l={0} t={FOOTER_TOP} w={1200} h={96} style={{ background: COLORS.ink }} />
            <Text l={60} t={566} w={700} size={28} weight={600} style={{ color: COLORS.surface }}>
                {spec.meta}
            </Text>
            {whiteLogo(944, 552)}
        </Card>
    )
}
