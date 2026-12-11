import type { Money, PageCardInput, Person, PreviewSubject } from './types'

/*
 * Every card the gallery (/dev/social-previews), the render diff and the tests
 * draw. Ids that match a mock reference image (mono projects/social-previews/
 * qa/reference/<id>.png) are the mock-parity set. Each card PR adds its kind's
 * fixtures here.
 */

export type PreviewFixture = { id: string; subject: PreviewSubject }

/** Inputs every card that prints people or money is tested with. */
export const EDGE = {
    longName: { name: 'maximilianoalejandro' } satisfies Person,
    longEns: { name: 'maximilianoalejandro.eth' } satisfies Person,
    peanutName: { name: 'konrad.peanut.me' } satisfies Person,
    address: { address: '0x1234567890abcdef1234567890abcdef1234abcd' } satisfies Person,
    fiveDigitAmount: { amount: '12345.67', currency: 'USD' } satisfies Money,
    emojiNote: 'Asado del sábado 🥩🔥 con los pibes',
    cjkNote: '晚饭 dinner 🍜',
    longNote: 'Gracias por el asado del sábado, la próxima invito yo sin falta',
} as const

export const FIXTURES: PreviewFixture[] = [
    // D-A in its four languages (mock parity)
    { id: 'D-A.en', subject: { kind: 'default', locale: 'en' } },
    { id: 'D-A.es-419', subject: { kind: 'default', locale: 'es-419' } },
    { id: 'D-A.es-AR', subject: { kind: 'default', locale: 'es-AR' } },
    { id: 'D-A.pt-BR', subject: { kind: 'default', locale: 'pt-BR' } },
    // a helper page that passes its own title and description
    {
        id: 'default.page-title',
        subject: {
            kind: 'default',
            locale: 'pt-BR',
            title: 'Carreiras no Peanut: vagas abertas para engenharia, design e crescimento',
            description: 'Trabalhe com a gente.',
        },
    },
    { id: 'default.unreadable', subject: { kind: 'unreadable' } },
    // headline family (sp3); H1-H10 are the mock-parity set
    ...[
        page('H1', 'es-AR', '/es-ar/argentina', 'Peanut en Argentina: pagos QR con Mercado Pago | Peanut', {
            entity: 'Argentina',
        }),
        page('H2', 'pt-BR', '/pt-br/send-money-to/brazil', 'Enviar dinheiro ao Brasil: Pix sem IOF | Peanut', {
            entity: 'Brasil',
        }),
        page(
            'H3',
            'es-AR',
            '/es-ar/pay-with/mercadopago',
            'Pagá un QR de Mercado Pago: desde tu saldo en dólares digitales | Peanut',
            {
                entity: 'Mercado Pago',
            }
        ),
        page('H4', 'es-AR', '/es-ar/compare/peanut-vs-wise', 'Peanut vs Wise 2026: pagos QR y costos | Peanut', {
            entity: 'Wise',
        }),
        page('H5', 'en', '/peanut-card', 'Peanut Card in US dollars | Peanut', {
            chip: 'Card',
            pre: 'Tap in pink.',
            kicker: 'PEANUT CARD',
            line: 'A Visa card in US dollars',
            art: 'peanut-card-hand',
        }),
        page('H6', 'es-AR', '/es-ar/use-cases/comercios-qr', 'Pagá en comercios con QR | Peanut', {
            kicker: '+1M',
            line: 'comercios con QR de Mercado Pago',
            entity: 'Argentina',
        }),
        page('H7', 'en', '/en/stories/lynn', 'Lynn: Familiar QR payments in two countries | Peanut', {
            entity: 'Lynn',
        }),
        page(
            'H8',
            'es-AR',
            '/es-ar/help/pix-without-cpf',
            'Pix sin CPF: cómo pagar en Brasil como extranjero | Ayuda Peanut'
        ),
        page('H9', 'es-AR', '/es-ar/content', 'Guías de Peanut | Peanut'),
        page('H10', 'es-AR', '/es-ar/status', 'Estado de Peanut: disponibilidad del servicio | Peanut'),
        // the split rule on a real title: pre "Peanut en", kicker ARGENTINA, line "Pagos QR"
        page('page.split', 'es-AR', '/es-ar/argentina', 'Peanut en Argentina: pagos QR | Peanut', {
            entity: 'argentina',
        }),
        // no name in the title (frontmatter name in English): the plain card
        page(
            'page.no-entity',
            'es-AR',
            '/es-ar/receive-money-from/united-states',
            'Recibí dinero de Estados Unidos | Peanut',
            {
                entity: 'United States',
            }
        ),
        // a name too long for a 90 px kicker: the plain card
        page(
            'page.long-kicker',
            'en',
            '/en/compare/peanut-vs-binance-p2p',
            'Peanut vs Binance P2P 2026: QR & Costs | Peanut',
            {
                entity: 'Binance P2P',
            }
        ),
        // a story without a portrait keeps the headline layout
        page(
            'page.story-no-photo',
            'pt-BR',
            '/pt-br/stories/cat',
            'Cat: pagamentos QR, das lojas ao dentista | Peanut',
            { entity: 'Cat' }
        ),
        page(
            'page.story-mei',
            'es-419',
            '/es-419/stories/mei',
            'Mei Lin: De un Salario en USDC a Pagos Diarios | Peanut',
            {
                entity: 'Mei Lin',
            }
        ),
        // a country without art; Yape has no logo
        page('page.country-no-art', 'en', '/en/peru', 'Peanut in Peru: pay with QR | Peanut', { entity: 'Peru' }),
        page('page.pay-with-yape', 'en', '/en/pay-with/yape', 'What is Yape in Peru? | Peanut', { entity: 'Yape' }),
        page('page.receive', 'en', '/en/receive-money-from/brazil', 'Receive Money from Brazil | Peanut', {
            entity: 'Brazil',
        }),
        // feature pages: a logo disc and a sticker with its flag
        page('page.feature-disc', 'en', '/qr-payments/argentina', 'Pay Mercado Pago QRs in Argentina | Peanut', {
            chip: 'QR payments',
            pre: 'No DNI?',
            kicker: 'NO PROBLEM',
            line: 'Pay Mercado Pago QRs in Argentina with your passport.',
            art: 'mercado-pago',
        }),
        page(
            'page.feature-sticker',
            'en',
            '/tools/brazil-pix-tourist-calculator',
            'Brazil Pix Tourist Calculator | Peanut',
            {
                chip: 'Calculator',
                pre: 'Pix for tourists in',
                kicker: 'BRAZIL',
                line: 'What a card, cash and Peanut cost you',
                art: 'br-tucano',
            }
        ),
        // a kicker with a glyph Knerd lacks is drawn in Montserrat; a long line is cut at 90 characters
        page('page.unsafe-kicker', 'es-419', '/es-419/use-cases/viajes', 'Viajes | Peanut', {
            kicker: '¿YA VIAJAS?',
            line: 'Paga códigos QR locales en Argentina y Brasil desde tu saldo en dólares digitales, sin cambiar efectivo ni abrir cuentas',
        }),
        page('page.help-hub', 'pt-BR', '/pt-br/help', 'Central de ajuda | Peanut'),
        page(
            'page.topic',
            'en',
            '/en/content/send',
            'Send money | Peanut',
            { entity: 'Send money' },
            'Guides to send money abroad with Peanut'
        ),
    ],
    // I5, the /app card (sp4); English only, so one fixture is the whole set
    { id: 'I5', subject: { kind: 'app' } },
]

function page(
    id: string,
    locale: string,
    canonical: string,
    title: string,
    card?: PageCardInput,
    subline?: string
): PreviewFixture {
    return {
        id,
        subject: { kind: 'page', locale, title, description: 'Peanut', canonical, headline: title, subline, card },
    }
}
