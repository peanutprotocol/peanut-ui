import {
    ARGENTINA_CALCULATOR_COPY,
    BRAZIL_CALCULATOR_COPY,
    BRAZIL_TAX_DISCLAIMER,
    FREELANCER_CALCULATOR_COPY,
    TOOL_METADATA_COPY,
} from '../toolsCopy'
import { TOOL_LOCALES, TOOL_SLUGS } from '@/lib/seo/tools.types'

function collectStrings(value: unknown): string[] {
    if (typeof value === 'string') return [value]
    if (Array.isArray(value)) return value.flatMap(collectStrings)
    if (value && typeof value === 'object') return Object.values(value).flatMap(collectStrings)
    return []
}

describe('toolsCopy', () => {
    it('provides non-empty metadata, UI copy, and FAQs for every tool and locale', () => {
        for (const slug of TOOL_SLUGS) {
            for (const locale of TOOL_LOCALES) {
                const meta = TOOL_METADATA_COPY[slug][locale]
                expect(meta.title.trim().length).toBeGreaterThan(0)
                expect(meta.description.trim().length).toBeGreaterThan(0)
                expect(meta.ogTitle.trim().length).toBeGreaterThan(0)
                expect(meta.ogSubtitle.trim().length).toBeGreaterThan(0)
                expect(meta.schemaName.trim().length).toBeGreaterThan(0)
                expect(meta.schemaDescription.trim().length).toBeGreaterThan(0)
                expect(meta.breadcrumbName.trim().length).toBeGreaterThan(0)
            }
        }

        for (const locale of TOOL_LOCALES) {
            for (const copy of [
                ARGENTINA_CALCULATOR_COPY[locale],
                BRAZIL_CALCULATOR_COPY[locale],
                FREELANCER_CALCULATOR_COPY[locale],
            ]) {
                expect(copy.headlineLines[0].trim().length).toBeGreaterThan(0)
                expect(copy.headlineLines[1].trim().length).toBeGreaterThan(0)
                expect(copy.faqHeading.trim().length).toBeGreaterThan(0)
                expect(copy.faqs.length).toBeGreaterThanOrEqual(3)
                for (const faq of copy.faqs) {
                    expect(faq.question.trim().length).toBeGreaterThan(0)
                    expect(faq.answer.trim().length).toBeGreaterThan(0)
                }
            }
        }
    })

    it('never leaks banned margin or unverified savings percentages', () => {
        const allText = [
            ...collectStrings(TOOL_METADATA_COPY),
            ...collectStrings(ARGENTINA_CALCULATOR_COPY),
            ...collectStrings(BRAZIL_CALCULATOR_COPY),
            ...collectStrings(FREELANCER_CALCULATOR_COPY),
        ].join('\n')

        expect(allText).not.toMatch(/0[.,]50%/)
        expect(allText).not.toMatch(/3[.,]5%/)
        expect(allText).not.toMatch(/2[\s-–—]+11%/)
        expect(allText).not.toMatch(/\b7%/)
    })

    it('includes the verbatim localized tax disclaimer on Brazil and Freelancer calculators', () => {
        for (const locale of TOOL_LOCALES) {
            const expected = BRAZIL_TAX_DISCLAIMER[locale]
            expect(BRAZIL_CALCULATOR_COPY[locale].footnote).toBe(expected)
            expect(FREELANCER_CALCULATOR_COPY[locale].footnote).toContain(expected)
        }
    })

    it('uses voseo in es-ar and neutral Spanish in es-419', () => {
        expect(ARGENTINA_CALCULATOR_COPY['es-ar'].headlineLines[0]).toContain('Pagá')
        expect(ARGENTINA_CALCULATOR_COPY['es-ar'].leadLive).toContain('Compará'.toLowerCase())
        expect(ARGENTINA_CALCULATOR_COPY['es-ar'].enterAmountToCompare).toContain('Ingresá')
        expect(FREELANCER_CALCULATOR_COPY['es-ar'].headlineLines[1]).toContain('sueldo')

        expect(ARGENTINA_CALCULATOR_COPY['es-419'].headlineLines[0]).toContain('Paga')
        expect(ARGENTINA_CALCULATOR_COPY['es-419'].leadLive).toContain('compara')
        expect(ARGENTINA_CALCULATOR_COPY['es-419'].enterAmountToCompare).toContain('Ingresa')
        expect(FREELANCER_CALCULATOR_COPY['es-419'].headlineLines[1]).toContain('salario')
    })

    it('documents the 4,000 USD individual payment limit and Texas own-account rule in every locale', () => {
        for (const locale of TOOL_LOCALES) {
            const usAccountFaq = FREELANCER_CALCULATOR_COPY[locale].faqs.find((f) => f.id === 'us-account-name')
            expect(usAccountFaq?.answer).toContain(locale === 'es-ar' ? '4.000 USD' : '$4,000')
            expect(usAccountFaq?.answer).toContain('Texas')
        }
    })

    it('enforces Konrad pt-br glossary (no sem CPF) and uniform FAQ. headings', () => {
        const ptBrText = [
            ...collectStrings(TOOL_METADATA_COPY['argentina-tourist-payment-calculator']['pt-br']),
            ...collectStrings(TOOL_METADATA_COPY['brazil-pix-tourist-calculator']['pt-br']),
            ...collectStrings(TOOL_METADATA_COPY['freelancer-usd-salary-calculator']['pt-br']),
            ...collectStrings(ARGENTINA_CALCULATOR_COPY['pt-br']),
            ...collectStrings(BRAZIL_CALCULATOR_COPY['pt-br']),
            ...collectStrings(FREELANCER_CALCULATOR_COPY['pt-br']),
        ].join('\n')

        expect(ptBrText).not.toMatch(/sem\s+(precisar\s+de\s+)?cpf/i)

        for (const locale of TOOL_LOCALES) {
            expect(ARGENTINA_CALCULATOR_COPY[locale].faqHeading).toBe('FAQ.')
            expect(BRAZIL_CALCULATOR_COPY[locale].faqHeading).toBe('FAQ.')
            expect(FREELANCER_CALCULATOR_COPY[locale].faqHeading).toBe('FAQ.')
        }
    })
})
