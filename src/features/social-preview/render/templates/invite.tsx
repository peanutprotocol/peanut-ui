import { fitPx, knerdFit } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, CtaBand, Img, Knerd, Logo, Text } from '../primitives'

// the mock's PEANUT: 170 px in a box from y 166 (build_all.py INV)
const MOCK_SIZE = 170
const MOCK_TOP = 166
const TAGLINE_SIZE = 40

/** PEANUT's size: the mock's 170 px, fitted to 600 px so it stays inside the chat square */
export const inviteWordSize = (word: string): number => knerdFit(word, 600, MOCK_SIZE)

/**
 * I1, the invite card. Layout: build_all.py INV, L224-226. PEANUT is fitted to
 * 600 px and centred, so it stays inside the square chat apps crop (ruling 8);
 * a smaller word keeps the mock's vertical centre (the Knerd box is 1.02 x size).
 */
export function InviteCard({ spec }: { spec: Extract<CardSpec, { t: 'invite' }> }) {
    const size = inviteWordSize(spec.word)
    // a long name shrinks the intro so it stays clear of the star (x 150-240) and the mascot (x 930)
    const introSize = fitPx('montserrat-700', spec.intro, 700, 50)
    const [line1, line2] = spec.tagline
    return (
        <Card ground={COLORS.pink}>
            <Knerd
                word={spec.word}
                l={0}
                t={MOCK_TOP + 0.51 * (MOCK_SIZE - size)}
                w={1200}
                size={size}
                align="center"
            />
            <Img art="peanut-waving-hello" l={930} t={150} w={270} h={320} />
            <Img art="star" l={150} t={150} w={90} h={90} />
            <Img art="sparkle" l={190} t={340} w={76} h={76} />
            <Logo l={505} t={40} w={190} />
            <Text l={0} t={112} w={1200} size={introSize} weight={700} align="center">
                {spec.intro}
            </Text>
            <Text l={0} t={368} w={1200} size={TAGLINE_SIZE} align="center" style={{ lineHeight: 1.14 }}>
                {line1}
            </Text>
            <Text
                l={0}
                t={368 + 1.14 * TAGLINE_SIZE}
                w={1200}
                size={TAGLINE_SIZE}
                align="center"
                style={{ lineHeight: 1.14 }}
            >
                {line2}
            </Text>
            <CtaBand main={spec.cta} />
        </Card>
    )
}
