/**
 * Large amounts (ARS 1.000.000, 236.000,50) ran under the swap icon (Hugo, Release 174 review). The amount
 * steps down the existing heading tokens until it fits the room the row has, so amount and icon share one line
 * at 320 px as at 375 px.
 */
// the tokens in rem (globals.css): they render at rem × the root font size, which a user can raise
const FONT_STEPS = [
    ['text-heading-big-input', 3.25],
    ['text-heading-l', 2.25],
    ['text-heading-m', 1.875],
    ['text-heading-s', 1.5],
    ['text-heading-xs', 1.25],
] as const

/** the input's width in ch: a digit is 1ch, a separator about half, plus room for the caret */
export function amountWidthCh(fieldText: string): number {
    const separators = (fieldText.match(/[.,]/g) ?? []).length
    return fieldText.length - separators / 2 + 0.6
}

// ponytail: a Roboto Flex bold digit is ~0.57em; measure the glyphs if the font ever changes
const CH_EM = 0.58

/**
 * the largest token whose amount fits `roomPx` at root font size `rootPx`; without a measured room (first
 * paint, tests) the big input
 */
export function amountFontClass(fieldText: string, roomPx: number | null, rootPx = 16): string {
    if (!roomPx || roomPx <= 0) return FONT_STEPS[0][0]
    const widthEm = amountWidthCh(fieldText || '0.00') * CH_EM
    const step = FONT_STEPS.find(([, rem]) => widthEm * rem * rootPx <= roomPx)
    return (step ?? FONT_STEPS[FONT_STEPS.length - 1])[0]
}
