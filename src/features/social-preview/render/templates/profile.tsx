import { fitPx, textWidth } from '../../format'
import type { CardSpec } from '../../types'
import { art } from '../art'
import { COLORS } from '../primitives'

const NAME_SIZE = 150
const NAME_LETTER_SPACING_EM = -0.05
// the card's 48 px padding on both sides holds the scribble; the name stays inside the scribble's ends
const SCRIBBLE_MAX_W = 1200 - 2 * 48
const NAME_MAX_W = 880
// the scribble's ellipse narrows at its ends, so it reaches this far past the name on each side
const SCRIBBLE_REACH = 60

/**
 * P, the profile card, kept as it was before the sweep ("the profile card
 * stays", plan 2.5): a port of the old ProfileCardOG component with
 * localized lines. Same flow layout and elements, so satori's defaults for
 * h1, h2 and p keep their spacing. Two changes: a long name and its scribble
 * (and the scribble's height) are fitted to the card instead of running off it, and Montserrat 500 is drawn at 600, the
 * lightest weight the renderer registers.
 */
export function ProfileCard({ spec }: { spec: Extract<CardSpec, { t: 'profile' }> }) {
    const name = spec.name.toUpperCase()
    const nameSize = fitPx('montserrat-600', name, NAME_MAX_W, NAME_SIZE, NAME_LETTER_SPACING_EM)
    // the old card's width guess (0.9 em a letter), at the fitted size and kept on the card; never narrower
    // than the measured name, which wide letters (MMMM) make wider than the guess
    const measured = textWidth('montserrat-600', name, nameSize, NAME_LETTER_SPACING_EM)
    const scribbleWidth = Math.min(
        Math.max(Math.round(name.length * 0.9 * nameSize) + 80, Math.round(measured) + 2 * SCRIBBLE_REACH),
        SCRIBBLE_MAX_W
    )
    // the scribble's height and offset shrink with a fitted name, so its stroke stays off the line below
    const scale = nameSize / NAME_SIZE
    return (
        <div
            style={{
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 50,
                border: `3px solid ${COLORS.ink}`,
                backgroundColor: COLORS.pink,
                padding: 48,
                color: COLORS.ink,
                width: 1200,
                height: 630,
                fontFamily: 'Montserrat',
            }}
        >
            <h1 style={{ fontWeight: 600, fontSize: 46 }}>{spec.lead}</h1>
            <div
                style={{
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    marginBottom: 8,
                    width: '100%',
                }}
            >
                <h2 style={{ fontWeight: 600, fontSize: nameSize, margin: 0, letterSpacing: '-0.05em' }}>{name}</h2>
                <img
                    src={art('scribble').src}
                    width={scribbleWidth}
                    height={Math.round(250 * scale)}
                    alt=""
                    style={{
                        position: 'absolute',
                        top: Math.round(-50 * scale),
                        left: '50%',
                        transform: 'translateX(-50%)',
                    }}
                />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 16 }}>
                <p style={{ fontWeight: 600, fontSize: 50 }}>{spec.with}</p>
                <img src={art('peanut-icon').src} width={36} height={46} alt="" />
                <img src={art('wordmark').src} width={132} height={26} alt="" />
            </div>
        </div>
    )
}
