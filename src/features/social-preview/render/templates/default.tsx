import { knerdFit } from '../../format'
import type { CardSpec } from '../../types'
import { Card, COLORS, Img, lockupLayers, siteBand } from '../primitives'

/**
 * D-A, the site default (ruling 1): two Knerd lockups on pink and the big
 * waving mascot. Layout: build_all.py default_a(), L93-97. Both words share
 * one size, fitted to 575 px.
 */
export function DefaultCard({ spec }: { spec: Extract<CardSpec, { t: 'default' }> }) {
    const size = Math.min(...spec.lines.map(({ word }) => knerdFit(word, 575, 150)))
    const { words, labels } = lockupLayers(spec.lines, { l: 54, t: 60, w: 720, size })
    return (
        <Card ground={COLORS.pink}>
            {words}
            {siteBand('')}
            <Img art="coin-usd-face" l={1076} t={20} w={104} h={104} style={{ transform: 'rotate(12deg)' }} />
            <Img art="star" l={700} t={30} w={80} h={80} />
            <Img art="peanut-waving-hello" l={622} t={-27} w={583} h={650} />
            {labels}
        </Card>
    )
}
