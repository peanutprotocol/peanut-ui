import type { Lockup } from './types'

/**
 * The lockup rule (ruling 7): a label above a Knerd word, as on the landing
 * page. One source for the card renderer (render/primitives.tsx) and the
 * design-system page (/dev/ds/marketing/social-preview), so the documented
 * numbers are the drawn numbers.
 */
export const LOCKUP = {
    /** label size = 0.5 x Knerd size */
    labelScale: 0.5,
    /** Knerd top = label top + 0.95 x label size */
    wordDrop: 0.95,
    /** + 0.1 x Knerd size when the word has an accented capital */
    accentDrop: 0.1,
    /** next pair top = Knerd top + 0.9 x Knerd size + gap */
    wordAdvance: 0.9,
    gap: 10,
    /** left-aligned labels sit this far right of the Knerd word */
    labelIndent: 10,
    labelLetterSpacing: '-0.03em',
    labelLineHeight: 0.95,
    labelWeight: 800,
} as const

// a mark above the capital needs room under the label
const ACCENTED_CAPITAL = /[ÁÉÍÓÚÃÕÂÊÔÑÜ]/

export const hasAccentedCapital = (word: string): boolean => ACCENTED_CAPITAL.test(word.toUpperCase())

export type LockupPlacement = Lockup & { labelTop: number; wordTop: number }

/** Where each label and Knerd word of a stack of lockups sits, from the stack's top. */
export function placeLockups(
    pairs: readonly Lockup[],
    top: number,
    size: number
): { labelSize: number; placements: LockupPlacement[]; bottom: number } {
    const labelSize = Math.floor(LOCKUP.labelScale * size)
    const placements: LockupPlacement[] = []
    let y = top
    for (const pair of pairs) {
        const wordTop = y + labelSize * LOCKUP.wordDrop + (hasAccentedCapital(pair.word) ? LOCKUP.accentDrop * size : 0)
        placements.push({ ...pair, labelTop: y, wordTop })
        y = wordTop + LOCKUP.wordAdvance * size + LOCKUP.gap
    }
    return { labelSize, placements, bottom: y - LOCKUP.gap }
}
