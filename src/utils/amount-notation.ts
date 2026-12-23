// A local fiat amount is written the way its country writes money: in Argentina
// "15.000" is fifteen thousand pesos and the comma marks the cents. Read as a
// decimal point, a typed ARS 15.000 became ARS 15.00 (blind QA, release 171).
// The currency decides, not the app language: an ARS amount means the same in
// every language. USD and the other currencies keep the decimal point.
const DECIMAL_COMMA_LOCALE: Record<string, string> = {
    ARS: 'es-AR',
    BRL: 'pt-BR',
    R$: 'pt-BR',
    COP: 'es-CO',
    Col$: 'es-CO',
}

/** The locale that writes amounts of this denomination, or undefined for decimal-point money. */
export function decimalCommaLocale(symbol: string): string | undefined {
    return DECIMAL_COMMA_LOCALE[symbol]
}

/** The decimal mark a decimal-comma field shows: its own comma, or the dot the user typed as one. */
export type DecimalMark = ',' | '.'

/** Raw decimal text ("15000.5") as a decimal-comma field shows it ("15.000,5"), with the user's decimal mark. */
export function toDecimalCommaText(raw: string, mark: DecimalMark = ','): string {
    if (raw === '') return ''
    const [whole, fraction] = raw.split('.')
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    return fraction === undefined ? grouped : `${grouped}${mark}${fraction}`
}

/**
 * Whether an edit of a decimal-comma field pasted text that carries its own dot. Only the inserted part counts:
 * every other dot is a group dot the field drew, so deleting "45" from "12.345" is 123 and pasting "500" after
 * "1.000" is 1000500 (review of ui#4441).
 */
export function pastedDot(before: string, after: string): boolean {
    let start = 0
    while (start < before.length && start < after.length && before[start] === after[start]) start++
    let end = 0
    while (
        end < before.length - start &&
        end < after.length - start &&
        before[before.length - 1 - end] === after[after.length - 1 - end]
    )
        end++
    const inserted = after.slice(start, after.length - end)
    return inserted.length >= 2 && inserted.includes('.')
}

/**
 * One edit of a decimal-comma field, read as its user writes it. A dot typed on a keypad with no comma key stays
 * the decimal mark while two digits or fewer follow it, so "10.50" typed key by key is 10.50; a third digit makes
 * it the group dot of "15.000" (Chip on ui#4453: the dot used to vanish, and 10.50 became 1,050). A comma, or a
 * paste, reads as `fromDecimalCommaText`. Returns the decimal-point text and the mark the field shows.
 */
export function readDecimalCommaEdit(
    before: string,
    after: string,
    mark: DecimalMark
): { text: string; mark: DecimalMark } {
    const typedDot = after === `${before}.`
    // the typed dot marks the decimals already: a second dot changes nothing, and a comma takes its place
    // ("50.50," is 50,50), so the next digits are decimals too and never extend the amount
    if (mark === '.' && typedDot) return readDecimalCommaEdit(before, before, mark)
    if (mark === '.' && after === `${before},`) return { ...readDecimalCommaEdit(before, before, mark), mark: ',' }
    const pasted = pastedDot(before, after)
    if (pasted || after.includes(',')) return { text: fromDecimalCommaText(after, pasted), mark: ',' }
    const lastDot = after.lastIndexOf('.')
    if ((typedDot || mark === '.') && lastDot !== -1 && /^\d{0,2}$/.test(after.slice(lastDot + 1)))
        return { text: `${after.slice(0, lastDot).replace(/\./g, '')}.${after.slice(lastDot + 1)}`, mark: '.' }
    return { text: after.replace(/\./g, ''), mark: ',' }
}

/**
 * Decimal-comma field text back to decimal-point text: dots group, the comma
 * marks the decimals. With `pasted` (`pastedDot`), the text keeps a decimal
 * point it plainly holds: a copied US amount ("1,234.56": a dot after the last
 * comma) or one dot that does not close a group of three ("1234.56"), so it
 * never turns into a hundred times the amount.
 */
export function fromDecimalCommaText(text: string, pasted: boolean): string {
    const lastComma = text.lastIndexOf(',')
    if (lastComma !== -1 && text.lastIndexOf('.') > lastComma) return text
    if (pasted && lastComma === -1) {
        const digits = text.replace(/^[^\d.]+|[^\d.]+$/g, '')
        const oneDot = digits.indexOf('.') === digits.lastIndexOf('.')
        if (oneDot && !/^\d{1,3}(\.\d{3})+$/.test(digits)) return text
    }
    return text.replace(/\./g, '').replace(',', '.')
}
