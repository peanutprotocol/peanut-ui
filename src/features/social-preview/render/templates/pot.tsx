import { fitPx, knerdFit } from '../../format'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, CtaBand, Img, Knerd, Logo, Text } from '../primitives'

// the mock's amount: 176 px in a box from y 122 (build_all.py POT)
const AMOUNT_SIZE = 176
const AMOUNT_TOP = 122
// the progress bar: a layout box at 300,380, 600 x 48; the coin rides the fill's right edge
const BAR_L = 300
const BAR_W = 600
const COIN = 88
const LINE_MAX_W = 1100

/** The amount's size: the mock's 176 px, fitted to 600 px so it stays inside the chat square */
export const potAmountSize = (amount: string): number => knerdFit(amount, 600, AMOUNT_SIZE)

/**
 * M2, a request that has received money. Layout: build_all.py POT, L243-246.
 * The amount is fitted to 600 px and centred (ruling 8). Without a goal there
 * is no "of" line, no bar and no coin. The bar and its fill are layout boxes
 * (fill, border, radius); the coin is the committed coin art.
 */
export function PotCard({ spec }: { spec: Extract<CardSpec, { t: 'pot' }> }) {
    const amountSize = potAmountSize(spec.amount)
    const fill = spec.progress === undefined ? null : Math.round(BAR_W * spec.progress)
    return (
        <Card ground={COLORS.pink}>
            <Knerd
                word={spec.amount}
                l={0}
                t={AMOUNT_TOP + 0.51 * (AMOUNT_SIZE - amountSize)}
                w={1200}
                size={amountSize}
                align="center"
            />
            <Logo l={40} t={36} w={170} />
            <Text
                l={0}
                t={70}
                w={1200}
                size={fitPx('montserrat-700', spec.intro, LINE_MAX_W, 46)}
                weight={700}
                align="center"
            >
                {spec.intro}
            </Text>
            {spec.goal ? (
                <Text l={0} t={320} w={1200} size={36} weight={600} align="center">
                    {spec.goal}
                </Text>
            ) : null}
            {fill === null ? null : (
                <Box
                    l={BAR_L}
                    t={380}
                    w={BAR_W}
                    h={48}
                    style={{
                        background: COLORS.surface,
                        border: `3px solid ${COLORS.ink}`,
                        borderRadius: 999,
                        overflow: 'hidden',
                    }}
                >
                    <Box
                        l={0}
                        t={0}
                        w={fill}
                        h={48}
                        style={{ background: COLORS.yellow, borderRight: `3px solid ${COLORS.ink}` }}
                    />
                </Box>
            )}
            {fill === null ? null : <Img art="coin-usd-face" l={BAR_L + fill - COIN / 2} t={360} w={COIN} h={COIN} />}
            <Text l={0} t={448} w={1200} size={32} weight={600} align="center">
                {spec.payers}
            </Text>
            <CtaBand main={spec.cta} />
        </Card>
    )
}
