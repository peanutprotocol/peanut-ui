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

/** Raw decimal text ("15000.5") as a decimal-comma field shows it ("15.000,5"). */
export function toDecimalCommaText(raw: string): string {
    if (raw === '') return ''
    const [whole, fraction] = raw.split('.')
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
    return fraction === undefined ? grouped : `${grouped},${fraction}`
}

/**
 * Decimal-comma field text back to decimal-point text: dots group, the comma
 * marks the decimals. A copied US amount ("1,234.56": a dot after the last
 * comma) passes through unchanged for the shared parser to read.
 */
export function fromDecimalCommaText(text: string): string {
    const lastComma = text.lastIndexOf(',')
    if (lastComma !== -1 && text.lastIndexOf('.') > lastComma) return text
    return text.replace(/\./g, '').replace(',', '.')
}
