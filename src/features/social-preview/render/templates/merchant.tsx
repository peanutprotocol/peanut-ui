import { fitPx, trunc } from '../../format'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, Knerd, Logo, Photo, Text, Wrap } from '../primitives'

const NAME_WIDTH = 560
const NAME_SIZE = 62
const NAME_MIN_SIZE = 36

/**
 * I3, the merchant card: name, "× PEANUT" and the line on pink, the
 * merchant's photo on the right. Layout: build_all.py MER, L230-233. Without a
 * photo the right panel stays pink; without a logo the disc is left out.
 * PEANUT is the mock's fixed 130 px: the word never changes and its box ends
 * at x 618, before the panel.
 */
export function MerchantCard({ spec }: { spec: Extract<CardSpec, { t: 'merchant' }> }) {
    const nameSize = Math.max(NAME_MIN_SIZE, fitPx('montserrat-800', spec.name, NAME_WIDTH, NAME_SIZE))
    return (
        <Card ground={COLORS.pink}>
            <Knerd word={spec.word} l={110} t={276} w={500} size={130} />
            {/* the mock's photo sits inside the panel's 3 px border, at x 643, and the card edge cuts it */}
            {spec.photo ? <Photo art={spec.photo} l={643} t={0} w={560} h={630} /> : null}
            <Box l={640} t={0} w={3} h={630} style={{ background: COLORS.ink }} />
            {spec.logo
                ? [
                      <Box
                          key="disc"
                          l={60}
                          t={56}
                          w={120}
                          h={120}
                          style={{ background: COLORS.ink, border: `3px solid ${COLORS.ink}`, borderRadius: 999 }}
                      />,
                      <Photo key="logo" art={spec.logo} l={63} t={59} w={114} h={114} radius={57} />,
                  ]
                : null}
            <Text l={64} t={200} w={NAME_WIDTH} size={nameSize} style={{ overflow: 'hidden' }}>
                {trunc('montserrat-800', spec.name, NAME_WIDTH, nameSize)}
            </Text>
            <Text l={64} t={300} w={60} size={64}>
                ×
            </Text>
            <Wrap l={64} t={436} w={540} size={38} maxLines={2} weight={700}>
                {spec.line}
            </Wrap>
            <Logo l={64} t={540} w={180} />
        </Card>
    )
}
