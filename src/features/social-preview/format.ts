import metrics from './font-metrics.generated.json'
import type { CardLocale, Money, Person } from './types'

/*
 * Text the cards print: names, notes, amounts, dates, and measured widths.
 * Satori has no measure API and does not clip `nowrap` text, so sizes are
 * fitted here from the fonts' own advance widths (font-metrics.generated.json,
 * written by scripts/social-preview-font-metrics.mjs). Plan: mono
 * projects/social-previews/architecture.md, sections 1.6 and 2.6.
 */

export type MetricFont = keyof typeof metrics

type FontMetrics = { unitsPerEm: number; missing: number; advances: Record<string, number> }
const FONTS = metrics as Record<MetricFont, FontMetrics>

/** Letter spacing of every Knerd word (`.pn-knerd`) */
export const KNERD_LETTER_SPACING_EM = -0.065
// the Knerd box pads 0.04em left and 0.06em right (primitives' <Knerd>)
const KNERD_SIDE_PADDING_EM = 0.1

/** The characters Knerd draws. A word with any other character falls back to Montserrat as a whole. */
export const KNERD_CHARSET: ReadonlySet<string> = new Set(Object.keys(FONTS.knerd.advances))

/** Every character of the word, as Knerd draws it (upper case), exists in the font. */
export const knerdSafe = (word: string): boolean => [...word.toUpperCase()].every((ch) => KNERD_CHARSET.has(ch))

export function textWidth(font: MetricFont, text: string, size: number, letterSpacingEm = 0): number {
    const { unitsPerEm, missing, advances } = FONTS[font]
    let units = 0
    for (const ch of text) units += advances[ch] ?? missing
    return (units / unitsPerEm) * size + [...text].length * letterSpacingEm * size
}

/** Width of the Knerd box: the upper-case word, its letter spacing and the side padding. */
export const knerdWidth = (word: string, size: number): number =>
    textWidth('knerd', word.toUpperCase(), size, KNERD_LETTER_SPACING_EM) + KNERD_SIDE_PADDING_EM * size

/** The largest whole size up to maxSize at which the text fits maxW. */
export function fitPx(font: MetricFont, text: string, maxW: number, maxSize: number, letterSpacingEm = 0): number {
    const width = textWidth(font, text, maxSize, letterSpacingEm)
    return Math.floor(Math.min(maxSize, (maxSize * maxW) / width))
}

/** The largest whole size up to maxSize at which the Knerd box fits maxW. */
export function knerdFit(word: string, maxW: number, maxSize: number): number {
    return Math.floor(Math.min(maxSize, (maxSize * maxW) / knerdWidth(word, maxSize)))
}

/** Cuts the text with "…" until it fits, so a right-aligned value stays right-aligned. */
export function trunc(font: MetricFont, text: string, maxW: number, size: number): string {
    if (textWidth(font, text, size) <= maxW) return text
    const chars = [...text]
    while (chars.length > 1 && textWidth(font, chars.join('') + '…', size) > maxW) chars.pop()
    return chars.join('') + '…'
}

/**
 * How many lines the text takes when wrapped at spaces into width, as the
 * renderer wraps it. A word wider than the box takes a line of its own.
 */
export function lineCount(font: MetricFont, text: string, width: number, size: number): number {
    const space = textWidth(font, ' ', size)
    let lines = 1
    let used = 0
    for (const word of text.split(/\s+/).filter(Boolean)) {
        const w = textWidth(font, word, size)
        if (used > 0 && used + space + w > width) {
            lines++
            used = w
        } else used += (used > 0 ? space : 0) + w
    }
    return lines
}

/** The first size, largest first, at which the text wraps into at most maxLines; else the smallest. */
export function wrapSize(
    font: MetricFont,
    text: string,
    width: number,
    sizes: readonly number[],
    maxLines: number
): number {
    return sizes.find((size) => lineCount(font, text, width, size) <= maxLines) ?? sizes[sizes.length - 1]
}

/** Cuts to at most max characters, the last one "…". */
export function cut(text: string, max: number): string {
    const chars = [...text]
    return chars.length <= max ? text : chars.slice(0, max - 1).join('') + '…'
}

/** Longest string a sealed card spec may hold (seal.ts shape check). */
export const SPEC_TEXT_MAX = 160
/** Card titles, and so every card's alt text */
export const TITLE_MAX = 60
const NAME_MAX = 16
const NOTE_MAX = 36

/** A wallet address as the API writes it */
export const ADDRESS = /^0x[0-9a-f]{40}$/i

// The characters every Montserrat weight draws (the three share one set). Any
// other character (emoji, CJK, bidi controls, rare punctuation) would make the
// renderer fetch a fallback font from a CDN at render time (plan section 1.5).
const MONTSERRAT_CHARSET: ReadonlySet<string> = new Set(Object.keys(FONTS['montserrat-800'].advances))
export const drawable = (text: string) => [...text].every((ch) => MONTSERRAT_CHARSET.has(ch))

/**
 * A person as a card prints them: name, else a short address; ".peanut.me"
 * dropped; 16 characters. A name Montserrat cannot draw (an emoji ENS name)
 * gives way to the address.
 */
export function cardName(person: Person): string | null {
    const name = person.name?.trim().replace(/\.peanut\.me$/i, '')
    if (name && drawable(name)) return ADDRESS.test(name) ? shortAddress(name) : cut(name, NAME_MAX)
    const address = person.address?.trim()
    return address ? shortAddress(address) : null
}

const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`

/** The text with every character Montserrat cannot draw turned into a space, and spaces collapsed. */
export function printable(text?: string | null): string {
    const kept = [...(text ?? '')].map((ch) => (MONTSERRAT_CHARSET.has(ch) ? ch : ' ')).join('')
    return kept.replace(/\s+/g, ' ').trim()
}

/** A payment note as a card quotes it, or undefined when nothing printable is left. */
export function cardNote(note?: string | null): string | undefined {
    const clean = printable(note)
    return clean ? `“${cut(clean, NOTE_MAX)}”` : undefined
}

/**
 * "USD 25", "USD 1,250.50" (ruling 13): ISO code, a space, the number; two
 * decimals only when the amount is not whole. Spanish and Portuguese group
 * with a period and use a decimal comma. From ten million up it is short
 * ("USD 10.2M"), so a huge typed amount still fits the card. The amount is a
 * non-negative decimal string; loaders turn anything else into an unreadable
 * subject.
 */
export function formatAmount(money: Money, locale: CardLocale): string {
    const cents = Math.round(Number(money.amount) * 100)
    if (cents >= SHORT_FROM * 100) return `${money.currency.toUpperCase()} ${shortNumber(cents / 100, locale)}`
    const [group, decimal] = locale === 'en' ? [',', '.'] : ['.', ',']
    const whole = Math.floor(cents / 100)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, group)
    const fraction = cents % 100 === 0 ? '' : `${decimal}${String(cents % 100).padStart(2, '0')}`
    return `${money.currency.toUpperCase()} ${whole}${fraction}`
}

const SHORT_FROM = 10_000_000
const SHORT_MAX = 999e12

/** "10.2M", "293B"; past 999 trillion "999T+", because a typed link can hold any number of digits */
function shortNumber(value: number, locale: CardLocale): string {
    // es-AR for all Spanish: ICU writes es-419 with a decimal point, and the cards use a comma
    const tag = locale.startsWith('es') ? 'es-AR' : locale
    const short = new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 })
        .format(Math.min(value, SHORT_MAX))
        // ICU puts a no-break space before the unit, which the card fonts may lack
        .replace(/\s/g, ' ')
    return value > SHORT_MAX ? `${short}+` : short
}

/**
 * "8 Dec 2026": the date only, in UTC, because the backend stores no time zone
 * (ruling 6). `monthsShort` is the catalog's space-separated month list.
 */
export function formatCardDate(iso: string, monthsShort: string): string | null {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return null
    const month = monthsShort.split(' ')[date.getUTCMonth()]
    return `${date.getUTCDate()} ${month} ${date.getUTCFullYear()}`
}
