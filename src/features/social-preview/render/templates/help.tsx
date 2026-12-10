import { wrapSize } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, Img, Pill, siteBand, Wrap } from '../primitives'

type Spec = Extract<CardSpec, { t: 'help' }>

/** H8: a help article, calm on purpose (rarely shared): its title and the phone buddy. Layout: build_all.py tile L175-177. */
export function HelpCard({ spec }: { spec: Spec }) {
    return (
        <Card ground={COLORS.cream}>
            <Img art="phone-buddy" l={860} t={120} w={300} h={320} />
            {siteBand(spec.footer)}
            <Pill l={60} t={50}>
                {spec.chip}
            </Pill>
            <Wrap
                l={64}
                t={150}
                w={760}
                size={wrapSize('montserrat-800', spec.title, 760, [64, 54, 46], 4)}
                maxLines={4}
            >
                {spec.title}
            </Wrap>
        </Card>
    )
}
