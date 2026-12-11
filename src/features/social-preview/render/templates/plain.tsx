import { wrapSize } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, siteBand, Wrap } from '../primitives'

type Spec = Extract<CardSpec, { t: 'plain' }>

/** H10: the fallback with nothing but the title, without "| Peanut". Layout: build_all.py tile L181-182. */
export function PlainCard({ spec }: { spec: Spec }) {
    return (
        <Card ground={COLORS[spec.ground]}>
            {siteBand(spec.footer)}
            <Wrap
                l={64}
                t={150}
                w={1000}
                size={wrapSize('montserrat-800', spec.title, 1000, [76, 64, 54], 4)}
                maxLines={4}
            >
                {spec.title}
            </Wrap>
        </Card>
    )
}
