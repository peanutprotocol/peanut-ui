import { knerdFit, wrapSize } from '../../format'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, Img, Knerd, Pill, siteBand, Wrap } from '../primitives'

type Spec = Extract<CardSpec, { t: 'story' }>

/**
 * H7: the person's name in Knerd and their portrait in a panel on the right.
 * The portrait is exported already cropped to the panel (scripts/
 * export-social-preview-art.mjs). Layout: build_all.py tile L171-174.
 */
export function StoryCard({ spec }: { spec: Spec }) {
    const size = knerdFit(spec.kicker, 680, 190)
    return (
        <Card ground={COLORS.yellow}>
            <Knerd word={spec.kicker} l={54} t={124} w={680} size={size} />
            <Img art={spec.photo} l={760} t={0} w={440} h={538} />
            <Box l={760} t={0} w={440} h={538} style={{ borderLeft: `3px solid ${COLORS.ink}` }} />
            {siteBand(spec.footer)}
            <Pill l={60} t={50}>
                {spec.chip}
            </Pill>
            {spec.line ? (
                <Wrap
                    l={64}
                    t={124 + 0.9 * size + 17}
                    w={660}
                    size={wrapSize('montserrat-800', spec.line, 660, [50, 44, 38], 3)}
                    maxLines={3}
                >
                    {spec.line}
                </Wrap>
            ) : null}
        </Card>
    )
}
