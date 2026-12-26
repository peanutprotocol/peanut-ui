import path from 'path'
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer'
import { ReceiptPdfWordmark } from './receipt-pdf-wordmark'
// `import type` (not `import { type … }`): guaranteed statement-level elision,
// so this module's runtime graph stays react-pdf-only.
import type { ReceiptPdfModel } from './receipt-pdf-model'

// The brand fonts, read from the folder the link-preview cards read too (src/features/social-preview/render/fonts.ts).
const fontDir = path.join(process.cwd(), 'src', 'assets', 'fonts')
Font.register({
    family: 'Montserrat',
    fonts: [
        { src: path.join(fontDir, 'montserrat-medium.ttf'), fontWeight: 500 },
        { src: path.join(fontDir, 'montserrat-semibold.ttf'), fontWeight: 600 },
    ],
})
Font.register({
    family: 'Noto Sans SC',
    src: path.join(fontDir, 'noto-sans-sc-medium.ttf'),
    fontWeight: 500,
})
// Prose must never hyphenate, and an identifier must never gain a hyphen.
// Keep standard EVM addresses and hashes intact in the widened value column;
// only longer identifiers receive explicit, character-preserving line breaks
// (see `breakableIdentifier`).
Font.registerHyphenationCallback((word) => [word])

const IDENTIFIER_MIN_LENGTH = 24
// The value column is intentionally wide enough for a full EVM address and a
// 32-byte transaction hash. Only identifiers longer than that need wrapping.
const IDENTIFIER_LINE_LENGTH = 66

const isIdentifierLike = (value: string) =>
    value.length >= IDENTIFIER_MIN_LENGTH && /^[0-9a-zA-Z:_-]+$/.test(value) && /[0-9]/.test(value)

/**
 * Hard-wraps a long unbroken identifier so it stays inside its column.
 *
 * Two approaches were rejected first: the hyphenation callback DOES wrap, but
 * react-pdf renders a hyphen at the break, and a hash someone reads off the
 * page must not gain a character; zero-width spaces are invisible but react-pdf
 * does not treat them as break opportunities, so the value still overflowed.
 * An explicit newline is deterministic and adds no visible character. The line
 * length is conservative for the value column at this font size — the wrap only
 * needs to beat the column, not fill it exactly. Copied text carries the
 * newlines, which is the accepted trade-off for never altering the characters.
 */
export function breakableIdentifier(value: string): string {
    if (!isIdentifierLike(value)) return value
    const lines: string[] = []
    for (let i = 0; i < value.length; i += IDENTIFIER_LINE_LENGTH) {
        lines.push(value.slice(i, i + IDENTIFIER_LINE_LENGTH))
    }
    return lines.join('\n')
}

// react-pdf cannot read CSS variables, so the PDF keeps its own copy of the
// semantic tokens it paints with. The values must equal globals.css `@theme`;
// a test checks them. The card border and the dashed row rule are print-only
// values with no app token: the PDF keeps a light rule on purpose.
export const PDF_TOKENS = {
    foregroundPrimary: '#000000',
    foregroundSecondary: '#5f646d',
} as const
const grey = PDF_TOKENS.foregroundSecondary
const border = '#000000'

const styles = StyleSheet.create({
    page: {
        fontFamily: 'Montserrat',
        fontWeight: 500,
        fontSize: 9,
        color: PDF_TOKENS.foregroundPrimary,
        paddingVertical: 48,
        paddingHorizontal: 56,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 28,
    },
    issuer: { textAlign: 'right', fontSize: 8, color: grey },
    issuerName: { fontWeight: 600, color: PDF_TOKENS.foregroundPrimary },
    title: { fontSize: 14, fontWeight: 600, marginBottom: 14 },
    amountCard: {
        borderWidth: 1.5,
        borderColor: border,
        borderRadius: 8,
        paddingVertical: 14,
        paddingHorizontal: 20,
        marginBottom: 16,
    },
    amount: { fontSize: 20, fontWeight: 600 },
    convertedAmount: { fontSize: 9, color: grey, marginTop: 4 },
    rowsCard: {
        borderWidth: 1.5,
        borderColor: border,
        borderRadius: 8,
        paddingHorizontal: 20,
        marginBottom: 16,
    },
    row: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 16,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#D5D5D5',
        borderBottomStyle: 'dashed',
    },
    lastRow: { borderBottomWidth: 0 },
    rowLabel: { color: grey, maxWidth: 88 },
    rowValueCol: { width: 370 },
    rowValue: { textAlign: 'right', fontSize: 8.5, fontWeight: 600 },
    rowNote: { textAlign: 'right', fontSize: 7.5, color: grey, marginTop: 2 },
    providerNote: { fontSize: 7.5, color: grey },
    providerName: { fontWeight: 600, color: PDF_TOKENS.foregroundPrimary, marginTop: 4 },
})

export function ReceiptPdfDocument({ model }: { model: ReceiptPdfModel }) {
    return (
        <Document
            language={model.locale}
            title={model.title}
            author={model.companyName}
            creator="Peanut"
            producer="peanut.me"
        >
            <Page
                size="A4"
                style={model.locale === 'zh-Hans' ? [styles.page, { fontFamily: 'Noto Sans SC' }] : styles.page}
            >
                {/* one issuer block, top only (TASK-22452): wordmark left,
                    issued-by (carries the company name) + address + site
                    right. the old bottom company footer is gone — the facts
                    appear once. */}
                <View style={styles.header}>
                    <ReceiptPdfWordmark width={84} />
                    <View style={styles.issuer}>
                        <Text style={styles.issuerName}>{model.issuedBy}</Text>
                        {model.companyAddressLines.map((line) => (
                            <Text key={line}>{line}</Text>
                        ))}
                        <Text>{model.site}</Text>
                    </View>
                </View>

                <Text style={styles.title}>{model.title}</Text>

                <View style={styles.amountCard}>
                    <Text style={styles.amount}>{model.amountDisplay}</Text>
                    {model.convertedAmountDisplay && (
                        <Text style={styles.convertedAmount}>{model.convertedAmountDisplay}</Text>
                    )}
                </View>

                <View style={styles.rowsCard}>
                    {model.rows.map((row, index) => (
                        <View
                            key={`${row.label}-${index}`}
                            style={index === model.rows.length - 1 ? [styles.row, styles.lastRow] : styles.row}
                        >
                            <Text style={styles.rowLabel}>{row.label}</Text>
                            <View style={styles.rowValueCol}>
                                <Text style={styles.rowValue}>{breakableIdentifier(row.value)}</Text>
                                {row.note && <Text style={styles.rowNote}>{row.note}</Text>}
                            </View>
                        </View>
                    ))}
                </View>

                {model.provider && (
                    <View style={styles.providerNote}>
                        <Text>{model.provider.intro}</Text>
                        <Text style={styles.providerName}>{model.provider.name}</Text>
                        {model.provider.addressLines.map((line) => (
                            <Text key={line}>{line}</Text>
                        ))}
                        {model.provider.termsUrl && <Text>{model.provider.termsUrl}</Text>}
                    </View>
                )}
            </Page>
        </Document>
    )
}

export async function renderReceiptPdf(model: ReceiptPdfModel): Promise<Buffer> {
    return renderToBuffer(<ReceiptPdfDocument model={model} />)
}
