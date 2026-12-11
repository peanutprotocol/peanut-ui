import { fitPx, knerdFit, textWidth, trunc } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, Img, Knerd, Pill, Text } from '../primitives'

const KICKER_SIZE = 118
// English UNLOCKED is 591 px at 118 (mock size); 600 keeps it there and lets
// DESBLOQUEADA shrink to fit inside the card
const KICKER_WIDTH = 600
const NAME_SIZE = 60
const NAME_MIN_SIZE = 36
const LINE_WIDTH = 460
const PILL_SIZE = 32
const PILL_MIN_WIDTH = 250

/** One size for both kicker lines: the largest at which each fits KICKER_WIDTH */
export const badgeKickerSize = ([top, bottom]: readonly [string, string]): number =>
    Math.min(knerdFit(top, KICKER_WIDTH, KICKER_SIZE), knerdFit(bottom, KICKER_WIDTH, KICKER_SIZE))

/**
 * I4, the badge card. Layout: build_all.py BAD, L234-236. Both kicker lines
 * share one size; the second line moves up as the size drops. As mocked, the
 * lettering crosses the right edge of the chat square (plan section 10, item 10).
 */
export function BadgeCard({ spec }: { spec: Extract<CardSpec, { t: 'badge' }> }) {
    const [top, bottom] = spec.kicker
    const size = badgeKickerSize(spec.kicker)
    const nameSize = Math.max(NAME_MIN_SIZE, fitPx('montserrat-800', spec.badgeName, 500, NAME_SIZE))
    // the mock's line box is 560 wide, but a longer name then runs under the lower sparkle at x 1040
    const lineSize = fitPx('montserrat-600', spec.line, LINE_WIDTH, 32)
    const pillWidth = Math.max(PILL_MIN_WIDTH, Math.ceil(textWidth('montserrat-800', spec.cta, PILL_SIZE)) + 64)
    return (
        <Card ground={COLORS.yellow}>
            <Knerd word={top} l={560} t={110} w={600} size={size} />
            <Knerd word={bottom} l={560} t={216 - (KICKER_SIZE - size)} w={600} size={size} />
            <Img art={spec.badgeArt} l={150} t={130} w={370} h={370} />
            <Img art="star" l={80} t={50} w={90} h={90} />
            <Img art="sparkle" l={1040} t={420} w={84} h={84} />
            <Img art="sparkle" l={1060} t={70} w={60} h={60} />
            <Text l={570} t={350} w={500} size={nameSize} style={{ overflow: 'hidden' }}>
                {trunc('montserrat-800', spec.badgeName, 500, nameSize)}
            </Text>
            <Text l={570} t={426} w={LINE_WIDTH} size={lineSize} weight={600}>
                {spec.line}
            </Text>
            <Pill l={570} t={490} w={pillWidth} h={76} size={PILL_SIZE}>
                {spec.cta}
            </Pill>
        </Card>
    )
}
