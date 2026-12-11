import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { art, type ArtKey } from './art'
import { LOCKUP, placeLockups } from '../lockup'
import { CARD_HEIGHT, CARD_WIDTH } from '../social-preview'
import type { Lockup } from '../types'
import { knerdSafe } from '../format'

/*
 * Layout primitives for the satori renderer: a 1:1 port of the approved mock
 * builder (mono local/social-previews-review-2026-12-10/mocks-3/build_all.py,
 * im, tx, kn, bx, card, LOGO, site_band, stack) with the same coordinates.
 * Every element sits absolutely on a 1200 x 630 card. Plan section 1.6.
 *
 * Satori quirks this file absorbs: it throws on a style key whose value is
 * undefined (clean), it has no ::after (Knerd is two stacked texts), and it has
 * no z-index (templates order the tree: Knerd words, then art, then labels).
 */

export const COLORS = {
    pink: '#ff90e8',
    yellow: '#ffc900',
    sky: '#90a8ed',
    green: '#29cc6a',
    cream: '#faf4f0',
    surface: '#ffffff',
    ink: '#000000',
    ink2: '#5f646d',
} as const

type Style = Record<string, string | number | undefined>

/** Drops keys whose value is undefined: satori throws on them. */
export const clean = (style: Style): CSSProperties =>
    Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)) as CSSProperties

const abs = (l: number, t: number, w?: number, h?: number, extra: Style = {}): CSSProperties =>
    clean({ position: 'absolute', left: l, top: t, width: w, height: h, display: 'flex', ...extra })

/** The card: 1200 x 630, Montserrat, ink text, with the mock's 3 px inset ink frame painted last. */
export function Card({ ground, children }: { ground: string; children: ReactNode }) {
    return (
        <div
            style={{
                width: CARD_WIDTH,
                height: CARD_HEIGHT,
                display: 'flex',
                position: 'relative',
                overflow: 'hidden',
                background: ground,
                fontFamily: 'Montserrat',
                color: COLORS.ink,
            }}
        >
            {children}
            <div
                style={abs(0, 0, CARD_WIDTH, CARD_HEIGHT, {
                    boxSizing: 'border-box',
                    border: `3px solid ${COLORS.ink}`,
                })}
            />
        </div>
    )
}

/** im(): a committed image, contained and centred in its box; rotation goes in style. */
export function Img({
    art: key,
    l,
    t,
    w,
    h,
    style = {},
}: {
    art: ArtKey
    l: number
    t: number
    w: number
    h: number
    style?: Style
}) {
    const { src, width, height } = art(key)
    const scale = Math.min(w / width, h / height)
    const iw = Math.round(width * scale)
    const ih = Math.round(height * scale)
    return (
        <div style={abs(l, t, w, h, { alignItems: 'center', justifyContent: 'center', ...style })}>
            <img src={src} alt="" width={iw} height={ih} style={{ width: iw, height: ih }} />
        </div>
    )
}

/**
 * im() with background-size: cover: a committed photo that fills its box,
 * cropped around the centre. A radius rounds the photo itself (the I3 logo disc).
 */
export function Photo({
    art: key,
    l,
    t,
    w,
    h,
    radius,
}: {
    art: ArtKey
    l: number
    t: number
    w: number
    h: number
    radius?: number
}) {
    return (
        <div style={abs(l, t, w, h)}>
            <img
                src={art(key).src}
                alt=""
                width={w}
                height={h}
                style={clean({ width: w, height: h, objectFit: 'cover', borderRadius: radius })}
            />
        </div>
    )
}

type Align = 'left' | 'center' | 'right'
const JUSTIFY: Record<Align, string> = { left: 'flex-start', center: 'center', right: 'flex-end' }

/** tx(): one line of Montserrat, never wrapped. Callers fit or cut it first (format.ts). */
export function Text({
    children,
    l,
    t,
    w,
    size,
    weight = 800,
    align = 'left',
    style = {},
}: {
    children: string
    l: number
    t: number
    w: number
    size: number
    weight?: 600 | 700 | 800
    align?: Align
    style?: Style
}) {
    return (
        <div
            style={abs(l, t, w, undefined, {
                fontFamily: 'Montserrat',
                fontSize: size,
                fontWeight: weight,
                lineHeight: 1.1,
                color: COLORS.ink,
                whiteSpace: 'nowrap',
                justifyContent: JUSTIFY[align],
                ...style,
            })}
        >
            {children}
        </div>
    )
}

/**
 * pill(): an ink pill with the label centred in surface white, weight 800.
 * Without w, the width grows with the text as in the mock (40 + 17 per character).
 */
export function Pill({
    children,
    l,
    t,
    w = 40 + [...children].length * 17,
    h = 50,
    size = 24,
}: {
    children: string
    l: number
    t: number
    w?: number
    h?: number
    size?: number
}) {
    return (
        <div
            style={abs(l, t, w, h, {
                background: COLORS.ink,
                color: COLORS.surface,
                borderRadius: 999,
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'Montserrat',
                fontSize: size,
                fontWeight: 800,
                lineHeight: 1.1,
                whiteSpace: 'nowrap',
            })}
        >
            {children}
        </div>
    )
}

/**
 * bx(): a layout box only (fill, border, hard shadow, radius). Never a drawing.
 * Children sit absolutely inside it, measured from inside the border, as in the mock.
 */
export function Box({
    l,
    t,
    w,
    h,
    style,
    children,
}: {
    l: number
    t: number
    w: number
    h: number
    style: Style
    children?: ReactNode
}) {
    return <div style={abs(l, t, w, h, { boxSizing: 'border-box', ...style })}>{children}</div>
}

export const WRAP_LINE_HEIGHT = 1.14

/**
 * wrap(): Montserrat that wraps at spaces, line-height 1.14. Callers size it
 * to at most maxLines (format.ts wrapSize); the box clips anything below as a
 * last guard.
 */
export function Wrap({
    children,
    l,
    t,
    w,
    size,
    maxLines,
    weight = 800,
}: {
    children: string
    l: number
    t: number
    w: number
    size: number
    maxLines: number
    weight?: 600 | 700 | 800
}) {
    return (
        <div
            style={abs(l, t, w, Math.ceil(maxLines * size * WRAP_LINE_HEIGHT), {
                fontFamily: 'Montserrat',
                fontSize: size,
                fontWeight: weight,
                lineHeight: WRAP_LINE_HEIGHT,
                color: COLORS.ink,
                overflow: 'hidden',
            })}
        >
            {children}
        </div>
    )
}

/**
 * The `.pn-knerd` word: white Knerd Filled with a black Knerd Outline copy
 * shifted up and left. Satori has no ::after, so the outline is a second text.
 */
function KnerdWord({ word, size }: { word: string; size: number }) {
    const layer = (fontFamily: string, color: string): Style => ({
        fontFamily,
        fontSize: size,
        lineHeight: 0.68,
        letterSpacing: '-0.065em',
        color,
        whiteSpace: 'nowrap',
        textTransform: 'uppercase',
        display: 'flex',
        padding: `${0.22 * size}px ${0.06 * size}px ${0.12 * size}px ${0.04 * size}px`,
    })
    return (
        <div style={{ position: 'relative', display: 'flex' }}>
            <div style={clean(layer('Knerd Filled', COLORS.surface))}>{word}</div>
            <div
                style={clean({
                    ...layer('Knerd Outline', COLORS.ink),
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    transform: `translate(${-0.045 * size}px, ${-0.03 * size}px)`,
                })}
            >
                {word}
            </div>
        </div>
    )
}

/**
 * kn(): a Knerd word in a box of width w, vertically centred, justified by
 * align. A word with a character Knerd lacks (a user's word: an og_kicker, a
 * name) is drawn whole in Montserrat 800 at 0.62 x the size: satori would
 * otherwise switch fonts for that word anyway (plan section 1.6). Rotation
 * goes in style.
 */
export function Knerd({
    word,
    l,
    t,
    w,
    size,
    align = 'left',
    style = {},
}: {
    word: string
    l: number
    t: number
    w: number
    size: number
    align?: Align
    style?: Style
}) {
    return (
        <div style={abs(l, t, w, undefined, { alignItems: 'center', justifyContent: JUSTIFY[align], ...style })}>
            {knerdSafe(word) ? (
                <KnerdWord word={word} size={size} />
            ) : (
                <div
                    style={{
                        fontFamily: 'Montserrat',
                        fontWeight: 800,
                        fontSize: Math.round(0.62 * size),
                        whiteSpace: 'nowrap',
                    }}
                >
                    {word}
                </div>
            )}
        </div>
    )
}

/**
 * stack(): the lockup rule (ruling 7, numbers in ../lockup.ts). Returns the two
 * layers apart, because the labels must be painted last, over the Knerd words
 * and the art.
 */
export function lockupLayers(
    pairs: readonly Lockup[],
    { l, t, w, size }: { l: number; t: number; w: number; size: number }
): { words: ReactElement[]; labels: ReactElement[] } {
    const { labelSize, placements } = placeLockups(pairs, t, size)
    const words = placements.map(({ word, wordTop }, i) => (
        <Knerd key={`w${i}`} word={word} l={l} t={wordTop} w={w} size={size} />
    ))
    const labels = placements.map(({ label, labelTop }, i) => (
        <Text
            key={`l${i}`}
            l={l + LOCKUP.labelIndent}
            t={labelTop}
            w={w}
            size={labelSize}
            weight={LOCKUP.labelWeight}
            style={{ letterSpacing: LOCKUP.labelLetterSpacing, lineHeight: LOCKUP.labelLineHeight }}
        >
            {label}
        </Text>
    ))
    return { words, labels }
}

/** LOGO(): the logo lockup at width w. */
export const Logo = ({ l, t, w = 190 }: { l: number; t: number; w?: number }) => (
    <Img art="logo-lockup" l={l} t={t} w={w} h={Math.round(w * 0.235)} />
)

/** white_logo(): the logo lockup on a white pill, for dark grounds. */
export const whiteLogo = (l: number, t: number): ReactElement[] => [
    <Box key="pill" l={l} t={t} w={200} h={60} style={{ background: COLORS.surface, borderRadius: 999 }} />,
    <Logo key="logo" l={l + 24} t={t + 12} w={152} />,
]

/** site_band(): white footer band, logo left, the site line right-aligned. */
export function siteBand(line: string): ReactElement[] {
    return [
        <Box
            key="band"
            l={0}
            t={538}
            w={CARD_WIDTH}
            h={92}
            style={{ background: COLORS.surface, borderTop: `3px solid ${COLORS.ink}` }}
        />,
        <Logo key="logo" l={56} t={562} />,
        ...(line
            ? [
                  <Text
                      key="line"
                      l={520}
                      t={568}
                      w={624}
                      size={28}
                      weight={600}
                      align="right"
                      style={{ color: COLORS.ink2 }}
                  >
                      {line}
                  </Text>,
              ]
            : []),
    ]
}

/** cta_band(): yellow call-to-action band across the bottom, the main line centred, an optional smaller line under it. */
export function CtaBand({ main, sub }: { main: string; sub?: string }) {
    return (
        <div
            style={abs(0, 514, CARD_WIDTH, 116, {
                boxSizing: 'border-box',
                background: COLORS.yellow,
                borderTop: `3px solid ${COLORS.ink}`,
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                fontFamily: 'Montserrat',
                color: COLORS.ink,
                lineHeight: 1.1,
                whiteSpace: 'nowrap',
            })}
        >
            <div style={{ display: 'flex', fontSize: 42, fontWeight: 800 }}>{main}</div>
            {sub ? <div style={{ display: 'flex', fontSize: 24, fontWeight: 600 }}>{sub}</div> : null}
        </div>
    )
}
