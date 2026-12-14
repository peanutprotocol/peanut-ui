import { textWidth, wrapSize } from '../../format'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, Img, Logo, Photo, Pill, Wrap } from '../primitives'

const LINE_WIDTH = 480
const LINE_SIZES = [56, 52, 48, 44] as const
const LINE_MAX_LINES = 3
const PILL_SIZE = 32
const PILL_MIN_WIDTH = 330
// 24 px a side keeps the mock's 330 px pill for "Sumate con Nita"; a longer call to action grows it
const PILL_PADDING = 48

/**
 * I2, the creator card: the creator's own art on the left, a pink panel with
 * their line, the call to action and the logo on the right. Layout:
 * build_all.py CRE, L227-229. Art and lines come from the creator's entry in
 * CREATOR_PAGE_EXPERIMENTS.
 */
export function CreatorCard({ spec }: { spec: Extract<CardSpec, { t: 'creator' }> }) {
    const lineSize = wrapSize('montserrat-800', spec.line, LINE_WIDTH, LINE_SIZES, LINE_MAX_LINES)
    const pillWidth = Math.max(
        PILL_MIN_WIDTH,
        Math.ceil(textWidth('montserrat-800', spec.cta, PILL_SIZE)) + PILL_PADDING
    )
    return (
        <Card ground={COLORS.cream}>
            <Photo art={spec.art.paper} l={0} t={0} w={1200} h={630} />
            <Img art={spec.art.wordmark} l={36} t={36} w={230} h={97} />
            <Img art={spec.art.cutout} l={304} t={30} w={306} h={600} />
            <Box
                l={620}
                t={0}
                w={580}
                h={630}
                style={{ background: COLORS.pink, borderLeft: `3px solid ${COLORS.ink}` }}
            />
            <Wrap l={660} t={130} w={LINE_WIDTH} size={lineSize} maxLines={LINE_MAX_LINES}>
                {spec.line}
            </Wrap>
            <Pill l={660} t={380} w={pillWidth} h={76} size={PILL_SIZE}>
                {spec.cta}
            </Pill>
            <Logo l={660} t={520} w={210} />
        </Card>
    )
}
