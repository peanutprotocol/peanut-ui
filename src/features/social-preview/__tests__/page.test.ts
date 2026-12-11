/** @jest-environment node */
import { cardFor } from '../card-for'
import { FIXTURES } from '../fixtures'
import { KNERD_CHARSET } from '../format'
import { MIN_KICKER_SIZE, splitHeadline, stripBrand } from '../kinds/page'
import { resolveCardLocale } from '../language'
import { pageTypeOf } from '../page-types'
import type { CardSpec, PreviewSubject } from '../types'

const specOf = (id: string): CardSpec => {
    const fixture = FIXTURES.find((f) => f.id === id)
    if (!fixture) throw new Error(`no fixture ${id}`)
    return cardFor(fixture.subject, resolveCardLocale(fixture.subject)).spec
}

const pageSubject = (over: Partial<Extract<PreviewSubject, { kind: 'page' }>>): PreviewSubject => ({
    kind: 'page',
    locale: 'en',
    title: 'T | Peanut',
    description: 'D',
    headline: 'T | Peanut',
    ...over,
})
const specFor = (subject: PreviewSubject) => cardFor(subject, resolveCardLocale(subject)).spec

describe('stripBrand (bug 14)', () => {
    it.each([
        ['Peanut en Argentina: pagos QR | Peanut', 'Peanut en Argentina: pagos QR'],
        ['Pix sin CPF: cómo pagar | Ayuda Peanut', 'Pix sin CPF: cómo pagar'],
        ['Pix sem CPF | Ajuda Peanut', 'Pix sem CPF'],
        ['Status — Peanut', 'Status'],
        ['Todo sobre Peanut', 'Todo sobre Peanut'],
    ])('%s -> %s', (headline, expected) => {
        expect(stripBrand(headline)).toBe(expected)
    })
})

describe('the split rule', () => {
    it('lifts the entity into the kicker, with the text around it as pre-label and line', () => {
        expect(splitHeadline('Peanut en Argentina: pagos QR', 'Argentina')).toEqual({
            pre: 'Peanut en',
            kicker: 'ARGENTINA',
            line: 'Pagos QR',
        })
    })

    it('ignores case and accents, and keeps the headline spelling in the kicker', () => {
        expect(splitHeadline('Pagá con Pix en Perú', 'peru')).toEqual({ pre: 'Pagá con Pix en', kicker: 'PERÚ' })
    })

    it('matches whole words only', () => {
        expect(splitHeadline('Pixel art payments', 'Pix')).toBeNull()
        expect(splitHeadline('Pay with Pix in Brazil', 'Pix')).toEqual({
            pre: 'Pay with',
            kicker: 'PIX',
            line: 'In Brazil',
        })
    })

    it('drops a leading dash or colon from the line and leaves an empty pre-label out', () => {
        expect(splitHeadline('Lynn — familiar QR payments', 'Lynn')).toEqual({
            kicker: 'LYNN',
            line: 'Familiar QR payments',
        })
        // a year in brackets after the name stays, without its brackets
        expect(splitHeadline('Peanut vs Wise (2026): Fees, Pix, QR & Custody', 'Wise')).toMatchObject({
            kicker: 'WISE',
            line: '2026: Fees, Pix, QR & Custody',
        })
    })

    it('gives nothing without an entity or when the entity is not in the headline', () => {
        expect(splitHeadline('Receive money from the US', undefined)).toBeNull()
        expect(splitHeadline('Recibí dinero de Estados Unidos', 'United States')).toBeNull()
    })
})

describe('page types by canonical path', () => {
    it.each([
        ['/es-ar/argentina', 'country', 'pink', { kind: 'sticker-flag', sticker: 'ar-mate', flag: 'flag-ar' }],
        [
            '/pt-br/send-money-to/brazil',
            'send',
            'green',
            { kind: 'sticker-flag', sticker: 'br-tucano', flag: 'flag-br' },
        ],
        ['/en/send-money-from/united-states/to/mexico', 'send', 'green', { kind: 'sticker-flag', sticker: 'mx-taco' }],
        ['/es-419/receive-money-from/colombia', 'receive', 'green', { kind: 'sticker-flag', sticker: 'co-arepa' }],
        ['/es-ar/pay-with/mercadopago', 'pay-with', 'yellow', { kind: 'disc', logo: 'mercado-pago' }],
        ['/en/pay-with/yape', 'pay-with', 'yellow', undefined],
        ['/en/deposit/sepa', 'deposit', 'yellow', undefined],
        ['/en/withdraw/pix', 'withdraw', 'yellow', undefined],
        ['/es-ar/compare/peanut-vs-wise', 'compare', 'cream', undefined],
        ['/en/use-cases/tourists', 'use-case', 'pink', { kind: 'single', art: 'phone-buddy' }],
        ['/en/stories/lynn', 'story', 'yellow', undefined],
        ['/es-ar/help/pix-without-cpf', 'help', 'cream', undefined],
        ['/es-ar/content', 'hub', 'sky', { kind: 'single', art: 'peanut-walking' }],
        ['/en/content/send', 'hub', 'sky', { kind: 'single', art: 'peanut-walking' }],
        ['/pt-br/help', 'hub', 'sky', { kind: 'single', art: 'peanut-walking' }],
        ['/en/stories', 'hub', 'sky', { kind: 'single', art: 'peanut-walking' }],
        ['/en/pricing', 'pricing', 'pink', undefined],
        ['/en/supported-networks', 'pricing', 'pink', undefined],
        ['/es-ar/status', 'status', 'pink', undefined],
        ['/peanut-card', 'feature', 'pink', undefined],
        ['/tools/brazil-pix-tourist-calculator', 'feature', 'pink', undefined],
        ['/careers', 'other', 'pink', undefined],
        ['https://peanut.me/en/peru', 'country', 'pink', undefined],
    ])('%s is a %s page on %s', (path, type, ground, art) => {
        const pageType = pageTypeOf(path)
        expect(pageType).toMatchObject({ type, ground })
        expect(pageType.art).toEqual(art)
    })

    it('gives the hubs their fixed copy and the stories with a portrait their photo', () => {
        expect(pageTypeOf('/es-ar/content')).toMatchObject({ hubCopy: 'content', ksize: 170 })
        expect(pageTypeOf('/en/content/send').hubCopy).toBeUndefined()
        expect(pageTypeOf('/en/stories/mei').photo).toBe('story-mei')
        expect(pageTypeOf('/en/stories/cat').photo).toBeUndefined()
        expect(pageTypeOf('/peanut-card').ksize).toBe(132)
    })
})

describe('page cards', () => {
    // the strings of the approved mocks (plan 2.3, mock-parity strings)
    it.each([
        [
            'H1',
            {
                t: 'headline',
                ground: 'pink',
                chip: 'País',
                pre: 'Peanut en',
                kicker: 'ARGENTINA',
                line: 'Pagos QR con Mercado Pago',
            },
        ],
        [
            'H2',
            {
                t: 'headline',
                ground: 'green',
                chip: 'Enviar dinheiro',
                pre: 'Enviar dinheiro ao',
                kicker: 'BRASIL',
                line: 'Pix sem IOF',
            },
        ],
        [
            'H3',
            {
                t: 'headline',
                ground: 'yellow',
                chip: 'Cómo pagar',
                pre: 'Pagá un QR de',
                kicker: 'MERCADO PAGO',
                line: 'Desde tu saldo en dólares digitales',
                art: { kind: 'disc', logo: 'mercado-pago' },
            },
        ],
        [
            'H4',
            {
                t: 'compare',
                chip: 'Comparativa',
                left: 'PEANUT',
                vs: 'vs',
                right: 'WISE',
                line: '2026: pagos QR y costos',
            },
        ],
        [
            'H5',
            {
                t: 'headline',
                ground: 'pink',
                chip: 'Card',
                pre: 'Tap in pink.',
                kicker: 'PEANUT CARD',
                line: 'A Visa card in US dollars',
                art: { kind: 'single', art: 'peanut-card-hand' },
            },
        ],
        ['H6', { t: 'number', chip: 'Guía', number: '+1M', line: 'comercios con QR de Mercado Pago', flag: 'flag-ar' }],
        [
            'H7',
            {
                t: 'story',
                chip: 'Story',
                kicker: 'LYNN',
                line: 'Familiar QR payments in two countries',
                photo: 'story-lynn',
            },
        ],
        ['H8', { t: 'help', chip: 'Ayuda', title: 'Pix sin CPF: cómo pagar en Brasil como extranjero' }],
        [
            'H9',
            {
                t: 'headline',
                ground: 'sky',
                chip: 'Guías',
                pre: 'Todo sobre Peanut',
                kicker: 'EXPLORÁ',
                line: 'Guías, países e historias',
            },
        ],
        ['H10', { t: 'plain', ground: 'pink', title: 'Estado de Peanut: disponibilidad del servicio' }],
    ])('%s draws the mocked strings', (id, expected) => {
        expect(specOf(id)).toMatchObject({ ...expected, footer: expect.any(String), audience: 'page' })
    })

    it('prints the site line in the card language, never an English footer on a Spanish card (bug 14)', () => {
        expect(specOf('H1')).toMatchObject({ locale: 'es-AR', footer: 'Cobrá del exterior. Pagá donde vivís.' })
        expect(specOf('H2')).toMatchObject({ locale: 'pt-BR', footer: 'Receba do exterior. Pague onde vive.' })
    })

    it('splits a real title: "Peanut en Argentina: pagos QR | Peanut"', () => {
        expect(specOf('page.split')).toMatchObject({ pre: 'Peanut en', kicker: 'ARGENTINA', line: 'Pagos QR' })
    })

    it('falls back to the plain title when the name is not in the headline', () => {
        expect(specOf('page.no-entity')).toMatchObject({
            t: 'plain',
            ground: 'green',
            title: 'Recibí dinero de Estados Unidos',
        })
    })

    it(`falls back to the plain title when the kicker would be smaller than ${MIN_KICKER_SIZE} px`, () => {
        expect(specOf('page.long-kicker')).toMatchObject({
            t: 'plain',
            title: 'Peanut vs Binance P2P 2026: QR & Costs',
        })
        const long = specFor(
            pageSubject({
                canonical: '/en/argentina',
                headline: 'Peanut in Argentina',
                card: { kicker: 'EXTRAORDINARILY LONG KICKER WORDS' },
            })
        )
        expect(long.t).toBe('plain')
    })

    it('draws a numeric kicker as the number card', () => {
        const spec = specFor(pageSubject({ canonical: '/en/use-cases/x', card: { kicker: '24/7' } }))
        expect(spec.t).toBe('headline')
        expect(specFor(pageSubject({ canonical: '/en/use-cases/x', card: { kicker: '1,000' } })).t).toBe('number')
        expect(specFor(pageSubject({ canonical: '/en/use-cases/x', card: { kicker: '50%' } })).t).toBe('number')
    })

    it('keeps the headline layout for a story without a portrait', () => {
        expect(specOf('page.story-no-photo')).toMatchObject({ t: 'headline', ground: 'yellow', kicker: 'CAT' })
    })

    it('places feature art by what it is: a logo in the disc, a sticker with its flag', () => {
        expect(specOf('page.feature-disc')).toMatchObject({ art: { kind: 'disc', logo: 'mercado-pago' } })
        expect(specOf('page.feature-sticker')).toMatchObject({
            art: { kind: 'sticker-flag', sticker: 'br-tucano', flag: 'flag-br' },
        })
    })

    it('cuts a long line at 90 characters', () => {
        const spec = specOf('page.unsafe-kicker')
        expect(spec).toMatchObject({ t: 'headline', kicker: '¿YA VIAJAS?' })
        const line = (spec as Extract<CardSpec, { t: 'headline' }>).line!
        expect([...line]).toHaveLength(90)
        expect(line.endsWith('…')).toBe(true)
    })

    it('uses the topic description as the line of a topic list', () => {
        expect(specOf('page.topic')).toMatchObject({
            t: 'headline',
            chip: 'Guides',
            kicker: 'SEND MONEY',
            line: 'Guides to send money abroad with Peanut',
        })
    })

    it('keeps the page title for search, unchanged', () => {
        const subject = FIXTURES.find((f) => f.id === 'H1')!.subject
        expect(cardFor(subject, 'es-AR')).toMatchObject({
            title: 'Peanut en Argentina: pagos QR con Mercado Pago | Peanut',
            description: 'Peanut',
            ogType: 'website',
        })
    })

    // Knerd lacks ¿ ¡ – — … and some symbols; a catalog or fixture word with one
    // would be drawn in Montserrat (plan 1.6). Only the fixture that shows that fallback may have one.
    it('keeps every Knerd word of the page fixtures inside the Knerd character set', () => {
        const words = FIXTURES.filter(({ id }) => id !== 'page.unsafe-kicker').flatMap(({ subject }) => {
            const spec = cardFor(subject, resolveCardLocale(subject)).spec
            if (spec.t === 'headline' || spec.t === 'story') return [spec.kicker]
            if (spec.t === 'compare') return [spec.right]
            if (spec.t === 'number') return [spec.number]
            return []
        })
        expect(words.length).toBeGreaterThan(10)
        expect(words.filter((word) => [...word].some((ch) => !KNERD_CHARSET.has(ch)))).toEqual([])
    })
})
