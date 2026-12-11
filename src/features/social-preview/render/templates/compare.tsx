import { COMPARE_LEFT } from '../../page-types'
import { fitPx, knerdFit, trunc } from '../../format'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, Knerd, Pill, siteBand, Text } from '../primitives'

type Spec = Extract<CardSpec, { t: 'compare' }>

const BOX = { l: 60, t: 318, w: 1080, h: 150 }
// 3 px border and 36 px padding on each side
const LINE_WIDTH = BOX.w - 2 * (3 + 36)

/**
 * H4: PEANUT vs the competitor, both Knerd words at one size, and the line in
 * a pink box with a hard shadow. Layout: build_all.py tile L159-163.
 */
export function CompareCard({ spec }: { spec: Spec }) {
    const size = Math.min(knerdFit(COMPARE_LEFT, 540, 150), knerdFit(spec.right, 460, 150))
    const lineSize = Math.max(34, fitPx('montserrat-800', spec.line, LINE_WIDTH, 50))
    const line = trunc('montserrat-800', spec.line, LINE_WIDTH, lineSize)
    return (
        <Card ground={COLORS.cream}>
            <Knerd word={COMPARE_LEFT} l={54} t={130} w={600} size={size} />
            <Knerd word={spec.right} l={700} t={130} w={460} size={size} />
            {siteBand(spec.footer)}
            <Box
                {...BOX}
                style={{
                    background: COLORS.pink,
                    border: `3px solid ${COLORS.ink}`,
                    boxShadow: `8px 8px 0 ${COLORS.ink}`,
                }}
            />
            <Pill l={60} t={50}>
                {spec.chip}
            </Pill>
            <Text l={606} t={186} w={90} size={60} align="center">
                {spec.vs}
            </Text>
            {line ? (
                <Text l={BOX.l + 39} t={BOX.t + (BOX.h - lineSize * 1.1) / 2} w={LINE_WIDTH} size={lineSize}>
                    {line}
                </Text>
            ) : null}
        </Card>
    )
}
