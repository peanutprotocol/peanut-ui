/** @jest-environment node */
import { openCard } from '@/features/social-preview/seal'
import type { CardSpec } from '@/features/social-preview/types'
import { buildToolMetadata } from '../tools'
import { TOOL_LOCALES, type ToolLocale, type ToolSlug } from '../tools.types'

function cardOf(slug: ToolSlug, locale: ToolLocale): CardSpec {
    const [image] = buildToolMetadata(slug, locale).openGraph?.images as { url: string }[]
    return openCard(new URL(image.url, 'https://peanut.me').searchParams.get('t')!, 'page')!
}

describe('calculator link-preview cards', () => {
    it.each([
        ['argentina-tourist-payment-calculator', 'en', 'Tourist payments in', 'ARGENTINA', 'Calculator'],
        ['argentina-tourist-payment-calculator', 'es-ar', 'Calculadora de pagos en', 'ARGENTINA', 'Calculadora'],
        ['argentina-tourist-payment-calculator', 'pt-br', 'Calculadora de pagamentos na', 'ARGENTINA', 'Calculadora'],
        ['brazil-pix-tourist-calculator', 'en', 'Pix for tourists in', 'BRAZIL', 'Calculator'],
        ['brazil-pix-tourist-calculator', 'es-419', 'Calculadora de Pix en', 'BRASIL', 'Calculadora'],
        ['brazil-pix-tourist-calculator', 'pt-br', 'Calculadora de Pix no', 'BRASIL', 'Calculadora'],
    ] as const)('%s in %s names its country', (slug, locale, pre, kicker, chip) => {
        expect(cardOf(slug, locale)).toMatchObject({
            t: 'headline',
            ground: 'pink',
            pre,
            kicker,
            chip,
            art: { kind: 'sticker-flag' },
        })
    })

    it.each(TOOL_LOCALES)('the salary calculator in %s draws its title', (locale) => {
        const title = buildToolMetadata('freelancer-usd-salary-calculator', locale).title as string
        expect(cardOf('freelancer-usd-salary-calculator', locale)).toMatchObject({
            t: 'plain',
            title: title.replace(' | Peanut', ''),
        })
    })
})
