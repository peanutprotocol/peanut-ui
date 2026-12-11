import { fitPx } from '../../format'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, Logo, Text } from '../primitives'

const TITLE_SIZE = 76
const TITLE_TOP = 210
// the mock's wrap() line height: a smaller title keeps the line's centre
const TITLE_LINE_HEIGHT = 1.14
const LINE_SIZE = 36
const CTA_SIZE = 34

/**
 * M4, a link that can no longer be paid or collected: a claimed or cancelled
 * send link, a closed request. Layout: build_all.py CLD, L250-252. The title
 * stays on one line, fitted to the mock's 1000 px; the CTA pill is a layout
 * box (pink fill, ink border, hard shadow), as in the mock.
 */
export function ClosedCard({ spec }: { spec: Extract<CardSpec, { t: 'closed' }> }) {
    const titleSize = fitPx('montserrat-800', spec.title, 1000, TITLE_SIZE)
    const lineSize = fitPx('montserrat-600', spec.line, 1100, LINE_SIZE)
    return (
        <Card ground={COLORS.cream}>
            <Logo l={505} t={70} w={190} />
            <Text
                l={100}
                t={TITLE_TOP + (TITLE_LINE_HEIGHT * (TITLE_SIZE - titleSize)) / 2}
                w={1000}
                size={titleSize}
                align="center"
                style={{ lineHeight: TITLE_LINE_HEIGHT }}
            >
                {spec.title}
            </Text>
            <Text l={0} t={330} w={1200} size={lineSize} weight={600} align="center" style={{ color: COLORS.ink2 }}>
                {spec.line}
            </Text>
            <Box
                l={440}
                t={430}
                w={320}
                h={80}
                style={{
                    background: COLORS.pink,
                    border: `3px solid ${COLORS.ink}`,
                    borderRadius: 999,
                    boxShadow: `6px 6px 0 ${COLORS.ink}`,
                }}
            />
            <Text l={440} t={430} w={320} size={CTA_SIZE} align="center" style={{ height: 80, alignItems: 'center' }}>
                {spec.cta}
            </Text>
        </Card>
    )
}
