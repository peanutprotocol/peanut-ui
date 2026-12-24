import { fitPx, trunc } from '../../format'
import type { CardSpec } from '../../types'
import { Box, Card, COLORS, Img, Logo, Text } from '../primitives'

// the mock's slip (build_receipt2.py slip(), T2) without its time row, so it is 50 px shorter
const SLIP_W = 420
const ROW_TOP = 110
const ROW_STEP = 50
const ROW_COUNT = 3
const ROW_SIZE = 30
const VALUE_W = 234
const AMOUNT_W = SLIP_W - 72
const AMOUNT_SIZE = 84
const AMOUNT_TOP = 322
// the receipt's success badge (--pn-badge-success)
const PAID_FILL = '#c7f9c6'

/** The total's size: the mock's 84 px, fitted to the slip's 348 px inner width */
export const receiptTotalSize = (total: string): number => fitPx('montserrat-800', total, AMOUNT_W, AMOUNT_SIZE)

/**
 * T2, a done payment: the paper slip on the left (logo, From, To, Date, the
 * total and the paid pill), the big thumbs-up on the right, on pink (ruling
 * 6). Layout: build_receipt2.py slip() and T2, with the time row removed and
 * the rows below it 50 px higher (plan 2.6). The slip is a layout box: white
 * fill, ink border, hard shadow, turned 3 degrees. Values are cut with "…" to
 * stay right-aligned; the total is fitted to the slip. The thumb crosses the
 * chat square crop; Konrad accepted that (ruling 8).
 */
export function ReceiptCard({ spec }: { spec: Extract<CardSpec, { t: 'receipt' }> }) {
    const totalSize = receiptTotalSize(spec.total)
    // a slip without the payer has two rows, centred in the space of three
    const rowTop = (i: number) => ROW_TOP + ROW_STEP * (i + (ROW_COUNT - spec.rows.length) / 2)
    const label = { size: ROW_SIZE, weight: 600, style: { color: COLORS.ink2 } } as const
    return (
        <Card ground={COLORS.pink}>
            <Box
                l={120}
                t={55}
                w={SLIP_W}
                h={520}
                style={{
                    background: COLORS.surface,
                    border: `3px solid ${COLORS.ink}`,
                    boxShadow: `8px 8px 0 ${COLORS.ink}`,
                    transform: 'rotate(-3deg)',
                    overflow: 'hidden',
                }}
            >
                <Logo l={(SLIP_W - 170) / 2} t={34} w={170} />
                {spec.rows.flatMap(({ label: rowLabel, value }, i) => [
                    <Text key={`l${i}`} l={36} t={rowTop(i)} w={200} {...label}>
                        {rowLabel}
                    </Text>,
                    <Text key={`v${i}`} l={SLIP_W - 270} t={rowTop(i)} w={VALUE_W} size={ROW_SIZE} align="right">
                        {trunc('montserrat-800', value, VALUE_W, ROW_SIZE)}
                    </Text>,
                ])}
                <Box l={36} t={268} w={AMOUNT_W} h={0} style={{ borderTop: `3px dashed ${COLORS.ink}` }} />
                <Text l={36} t={290} w={200} {...label}>
                    {spec.totalLabel}
                </Text>
                <Text l={36} t={AMOUNT_TOP + 0.55 * (AMOUNT_SIZE - totalSize)} w={AMOUNT_W} size={totalSize}>
                    {spec.total}
                </Text>
                <Box
                    l={36}
                    t={436}
                    w={170}
                    h={52}
                    style={{ background: PAID_FILL, border: `3px solid ${COLORS.ink}`, borderRadius: 999 }}
                />
                <Text l={36} t={436} w={170} size={26} align="center" style={{ height: 52, alignItems: 'center' }}>
                    {spec.paid}
                </Text>
            </Box>
            <Img art="hand-thumbs-up" l={640} t={150} w={470} h={485} />
            <Img art="sparkle" l={590} t={110} w={84} h={84} />
            <Img art="star" l={1060} t={90} w={90} h={90} />
        </Card>
    )
}
