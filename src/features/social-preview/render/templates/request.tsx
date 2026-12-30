import { fitPx, knerdFit } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, CtaBand, Knerd, Logo, Text } from '../primitives'

// the mock's amount: 210 px in a box from y 166 (build_all.py REQ)
const AMOUNT_SIZE = 210
const AMOUNT_TOP = 166
// the intro and note stay inside the card for a 16-character name and a 36-character note
const LINE_MAX_W = 1100

/** The amount's size: the mock's 210 px, fitted to 600 px so it stays inside the chat square */
export const requestAmountSize = (amount: string): number => knerdFit(amount, 600, AMOUNT_SIZE)

/**
 * M1, a request with an amount and nothing paid yet. Layout: build_all.py REQ,
 * L241-242. The amount is fitted to 600 px and centred (ruling 8) and keeps
 * the mock's vertical centre (the Knerd box is 1.02 x size).
 */
export function RequestCard({ spec }: { spec: Extract<CardSpec, { t: 'request' }> }) {
    const amountSize = requestAmountSize(spec.amount)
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
                t={104}
                w={1200}
                size={fitPx('montserrat-700', spec.intro, LINE_MAX_W, 52)}
                weight={700}
                align="center"
            >
                {spec.intro}
            </Text>
            {spec.note ? (
                <Text
                    l={0}
                    t={420}
                    w={1200}
                    size={fitPx('montserrat-600', spec.note, LINE_MAX_W, 38)}
                    weight={600}
                    align="center"
                >
                    {spec.note}
                </Text>
            ) : null}
            <CtaBand main={spec.cta} sub={spec.ctaSub} />
        </Card>
    )
}
