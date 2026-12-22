/**
 * The amount's type token by its length, so a large amount (ARS 1.000.000, 236.000,50) and the swap icon fit
 * on one line at 320 px (Hugo, Release 174 review). Separators count: they take room too.
 */
export function amountFontClass(fieldText: string): string {
    const length = fieldText.length
    if (length <= 6) return 'text-heading-big-input'
    if (length <= 9) return 'text-heading-l'
    return 'text-heading-m'
}
