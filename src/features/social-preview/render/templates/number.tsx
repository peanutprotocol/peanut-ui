import { knerdFit, wrapSize } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, Img, Knerd, Pill, siteBand, Wrap } from '../primitives'

type Spec = Extract<CardSpec, { t: 'number' }>

/** H6: a guide whose kicker is a number, with a flag when the page names a country. Layout: build_all.py tile L167-170. */
export function NumberCard({ spec }: { spec: Spec }) {
    return (
        <Card ground={COLORS.pink}>
            <Knerd word={spec.number} l={54} t={120} w={700} size={knerdFit(spec.number, 700, 230)} />
            {spec.flag && <Img art={spec.flag} l={900} t={150} w={210} h={210} />}
            {siteBand(spec.footer)}
            <Pill l={60} t={50}>
                {spec.chip}
            </Pill>
            {spec.line ? (
                <Wrap
                    l={64}
                    t={344}
                    w={700}
                    size={wrapSize('montserrat-800', spec.line, 700, [52, 44, 38], 3)}
                    maxLines={3}
                >
                    {spec.line}
                </Wrap>
            ) : null}
        </Card>
    )
}
