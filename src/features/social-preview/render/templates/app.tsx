import type { CardSpec } from '../../types'
import { Card, COLORS, Img, Knerd, Logo, siteBand, Text } from '../primitives'

type Spec = Extract<CardSpec, { t: 'app' }>

/**
 * I5: the app download card on sky, two Knerd lines and the phone buddy.
 * Layout: build_all.py APP, L237-238, in the mock's paint order. The kicker is
 * a fixed English constant, drawn at the mocked 150 px.
 */
export function AppCard({ spec }: { spec: Spec }) {
    const [first, second] = spec.kicker
    return (
        <Card ground={COLORS.sky}>
            <Logo l={56} t={44} w={180} />
            <Text l={64} t={150} w={700} size={40} weight={700}>
                {spec.intro}
            </Text>
            <Knerd word={first} l={54} t={190} w={700} size={150} />
            <Knerd word={second} l={54} t={326} w={700} size={150} />
            <Img art="phone-buddy" l={760} t={70} w={420} h={440} />
            {siteBand(spec.footer)}
        </Card>
    )
}
