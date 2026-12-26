/** @jest-environment node */
import { openCard } from '../../seal'
import { socialPreview } from '../../social-preview'
import type { PreviewSubject, SubjectOf } from '../../types'

const receipt = (overrides: Partial<SubjectOf<'receipt'>> = {}): SubjectOf<'receipt'> => ({
    kind: 'receipt',
    verb: 'send',
    status: 'done',
    from: { name: 'maria' },
    to: { name: 'konrad' },
    amount: { amount: '25', currency: 'USD' },
    date: '2026-12-08T14:05:00.000Z',
    ...overrides,
})

const specOf = (subject: PreviewSubject) => {
    const preview = socialPreview(subject)
    const [{ url }] = preview.openGraph!.images as { url: string }[]
    const audience = url.startsWith('/api/og/card') ? 'card' : 'page'
    return { preview, url, spec: openCard(new URL(url, 'https://peanut.me').searchParams.get('t')!, audience) }
}

describe('a done payment (T2)', () => {
    it('is a person card with From, To, the date only and the total, in English by default', () => {
        const { preview, url, spec } = specOf(receipt())

        expect(url).toMatch(/^\/api\/og\/card\?t=/)
        expect(preview.title).toBe('maria paid konrad USD 25')
        expect(preview.description).toBe('Paid on 8 Dec 2026')
        expect(spec).toEqual({
            v: 1,
            audience: 'card',
            locale: 'en',
            alt: 'maria paid konrad USD 25',
            t: 'receipt',
            rows: [
                { label: 'From', value: 'maria' },
                { label: 'To', value: 'konrad' },
                // ruling 6: no time of day, the backend stores no time zone
                { label: 'Date', value: '8 Dec 2026' },
            ],
            totalLabel: 'Total',
            total: 'USD 25',
            paid: 'Paid',
        })
    })

    it.each([
        ['es-AR', 'es-AR', ['De', 'Para', 'Fecha'], '8 dic 2026', 'Pagado', 'maria le pagó USD 1.250,50 a konrad'],
        ['es-CO', 'es-419', ['De', 'Para', 'Fecha'], '8 dic 2026', 'Pagado', 'maria le pagó USD 1.250,50 a konrad'],
        ['pt-BR', 'pt-BR', ['De', 'Para', 'Data'], '8 dez 2026', 'Pago', 'maria pagou USD 1.250,50 para konrad'],
    ])('speaks the payer’s language %s as %s, never the viewer’s', (tag, locale, labels, day, paid, title) => {
        const { preview, spec } = specOf(
            receipt({ initiatorLocale: tag, amount: { amount: '1250.5', currency: 'USD' } })
        )

        expect(preview.title).toBe(title)
        expect(spec).toMatchObject({ locale, paid, total: 'USD 1.250,50', alt: title })
        expect(spec?.t === 'receipt' && spec.rows.map(({ label }) => label)).toEqual(labels)
        expect(spec?.t === 'receipt' && spec.rows[2].value).toBe(day)
    })

    it('draws a request payment the same way, and a QR payment without its payer, in the merchant’s currency', () => {
        expect(specOf(receipt({ verb: 'request_payment' })).spec).toMatchObject({ t: 'receipt' })
        const { preview, spec } = specOf(
            receipt({
                verb: 'qr_payment',
                to: { name: 'Padaria Pão Quente' },
                amount: { amount: '503', currency: 'BRL' },
                initiatorLocale: 'pt-BR',
            })
        )
        expect(spec).toMatchObject({ t: 'receipt', total: 'BRL 503' })
        expect(spec?.t === 'receipt' && spec.rows).toEqual([
            { label: 'Para', value: 'Padaria Pão Que…' },
            { label: 'Data', value: '8 dez 2026' },
        ])
        expect(preview.title).toBe('Padaria Pão Que… recebeu BRL 503')
        expect(JSON.stringify([preview, spec])).not.toContain('maria')
    })

    it.each([
        ['en', 'Padaria Pão Que… received USD 25'],
        ['es-AR', 'Padaria Pão Que… recibió USD 25'],
    ])('titles a QR payment by its payee in %s', (initiatorLocale, title) => {
        const { preview } = specOf(receipt({ verb: 'qr_payment', to: { name: 'Padaria Pão Quente' }, initiatorLocale }))
        expect(preview.title).toBe(title)
    })

    it('prints an address payer as 0x1234…abcd and drops .peanut.me', () => {
        const { spec } = specOf(
            receipt({
                from: { address: '0x1234567890abcdef1234567890abcdef1234abcd' },
                to: { name: 'konrad.peanut.me' },
            })
        )
        expect(spec?.t === 'receipt' && spec.rows.map(({ value }) => value).slice(0, 2)).toEqual([
            '0x1234…abcd',
            'konrad',
        ])
    })

    it('cuts the title at 60 characters', () => {
        const { preview, spec } = specOf(
            receipt({
                from: { name: 'maximilianoalejandro' },
                to: { name: 'maximilianoalejandro.eth' },
                amount: { amount: '12345.67', currency: 'USD' },
                initiatorLocale: 'es-AR',
            })
        )
        expect([...(preview.title as string)].length).toBeLessThanOrEqual(60)
        expect(spec?.alt).toBe(preview.title)
    })
})

describe('a receipt that is no done payment between two people', () => {
    it.each([
        ['pending', { status: 'pending' as const }],
        ['failed', { status: 'failed' as const }],
        ['a withdrawal or deposit', { verb: 'other' as const }],
        ['no amount (a token that is no USD stablecoin)', { amount: undefined }],
        ['no payee name', { to: {} }],
        ['no payer', { from: undefined }],
        ['no date', { date: undefined }],
        ['a date that does not parse', { date: 'not a date' }],
    ])('gives %s the site default in the payer’s language', (_case, overrides) => {
        expect(specOf(receipt({ ...overrides, initiatorLocale: 'pt-BR' })).spec).toMatchObject({
            t: 'default',
            locale: 'pt-BR',
            audience: 'page',
        })
    })
})
