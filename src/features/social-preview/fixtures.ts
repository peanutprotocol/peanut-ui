import type { CreatorArt, Money, PageCardInput, Person, PreviewSubject, SubjectOf } from './types'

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

const KONRAD: Person = { name: 'konrad' }

// Nita's creator card as link-preview.ts in the creator pages feature builds it from her registry
// entry; a test there keeps these copies equal to the registry
const NITA_ART: CreatorArt = { paper: 'e1-paper', wordmark: 'e1-nita-wordmark', cutout: 'e1-nita-cutout' }
const nita = (id: string, locale: string, title: string, line: string, cta: string): PreviewFixture => ({
    id,
    subject: { kind: 'creator', username: 'juanacervio', locale, card: { title, art: NITA_ART, line, cta } },
})
// the mock's badge: MOST_RESTAURANTS_DEVCON draws foodie.svg from the API's badge art route
const FOODIE = {
    code: 'MOST_RESTAURANTS_DEVCON',
    name: 'Foodie',
    art: 'badge:foodie.d2e84fe9da3a.svg',
} as const
// the mock's send link: oscar sent USD 50 on 8 Dec 2026
const OSCAR: Person = { name: 'oscar' }
const claim = (
    status: 'open' | 'claimed' | 'cancelled',
    sender: Person,
    initiatorLocale?: string
): SubjectOf<'claim'> => ({
    kind: 'claim',
    status,
    sender,
    amount: { amount: '50', currency: 'USD' },
    sentOn: '2026-12-08T14:05:00.000Z',
    initiatorLocale,
})

// the mock's receipt: maria paid konrad USD 25 on 8 Dec 2026
const receipt = (initiatorLocale?: string, overrides: Partial<SubjectOf<'receipt'>> = {}): SubjectOf<'receipt'> => ({
    kind: 'receipt',
    verb: 'send',
    status: 'done',
    from: { name: 'maria' },
    to: { name: 'konrad' },
    amount: { amount: '25', currency: 'USD' },
    date: '2026-12-08T14:05:00.000Z',
    initiatorLocale,
    ...overrides,
})

// the mock's request: konrad asks USD 25 for Saturday's asado; the pot has USD 84 of USD 120 from 7 people
const request = (initiatorLocale?: string, overrides: Partial<SubjectOf<'request'>> = {}): SubjectOf<'request'> => ({
    kind: 'request',
    status: 'open',
    requester: KONRAD,
    asked: { amount: '25', currency: 'USD' },
    note: 'Asado del sábado',
    initiatorLocale,
    ...overrides,
})
const pot = (initiatorLocale?: string, overrides: Partial<SubjectOf<'request'>> = {}): SubjectOf<'request'> =>
    request(initiatorLocale, {
        asked: { amount: '120', currency: 'USD' },
        received: { amount: '84', currency: 'USD' },
        payers: 7,
        ...overrides,
    })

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
    // B-A (mock parity): the post's og_kicker on its first tag's ground and art
    {
        id: 'B-A',
        subject: {
            kind: 'blog',
            locale: 'pt-BR',
            title: 'Pix sem IOF no Peanut: entenda as regras em 2026',
            description: 'Pague com Pix sem IOF cobrado pelo Peanut.',
            canonical: '/pt-br/blog/iof-brasil-2026',
            kicker: 'SEM IOF',
            firstTag: 'brazil',
            date: '2026-10-23',
            author: 'konrad',
        },
    },
    // no og_kicker: the first tag's word for the locale, accented in es-AR
    blogFixture('blog.tag-word-es-AR', 'es-AR', 'Encontrá y usá las recompensas de Peanut', { firstTag: 'earn' }),
    blogFixture('blog.rewards-es-419', 'es-419', 'Guía práctica de Recompensas de Peanut', { firstTag: 'rewards' }),
    blogFixture('blog.card-en', 'en', 'Your Stablecoin Balance at Visa Merchants', {
        kicker: 'SPEND IT',
        firstTag: 'card',
    }),
    // a tag outside the table: pink, the mascot, the tag itself as the kicker
    blogFixture('blog.other-tag', 'en', 'How remote workers get paid in digital dollars', {
        firstTag: 'remote-work',
    }),
    // a tag word over 12 characters is left out; the title moves up
    blogFixture('blog.long-tag', 'pt-BR', 'Como receber pagamentos do exterior em dólares digitais sem complicação', {
        firstTag: 'cross-border-payments',
    }),
    blogFixture('blog.no-tag', 'en', 'Find and Use Peanut Rewards in Minutes', {}),
    // Knerd has no ¿ or ?: the kicker is set in Montserrat
    blogFixture('blog.missing-glyph', 'es-419', 'Qué cambia con las recompensas de Peanut', {
        kicker: '¿POR QUÉ?',
        firstTag: 'rewards',
    }),
    // I5, the /app card (sp4); English only, so one fixture is the whole set
    { id: 'I5', subject: { kind: 'app' } },
    // P, the profile card, in the owner's language (no mock: it keeps its pre-sweep look)
    { id: 'P.en', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'en' } },
    { id: 'P.es-419', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'es-MX' } },
    { id: 'P.es-AR', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'es-AR' } },
    { id: 'P.pt-BR', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'pt-BR' } },
    // an API without initiatorLocale yet, and a language with no cards: English
    { id: 'P.no-locale', subject: { kind: 'profile', person: { name: 'kkonrad' } } },
    { id: 'P.unknown-locale', subject: { kind: 'profile', person: { name: 'kkonrad' }, initiatorLocale: 'fr-FR' } },
    // the widest 12-character handle the signup rule allows
    { id: 'P.long-name', subject: { kind: 'profile', person: { name: 'mmmmmmmmmmmm' }, initiatorLocale: 'pt-BR' } },
    { id: 'P.short-name', subject: { kind: 'profile', person: { name: 'hugo' }, initiatorLocale: 'es-AR' } },

    // I1 invite, in the inviter's language (mock parity: es-AR)
    { id: 'I1', subject: { kind: 'invite', inviter: KONRAD, initiatorLocale: 'es-AR' } },
    { id: 'I1.en', subject: { kind: 'invite', inviter: KONRAD, initiatorLocale: 'en' } },
    { id: 'I1.es-419', subject: { kind: 'invite', inviter: KONRAD, initiatorLocale: 'es-MX' } },
    { id: 'I1.pt-BR', subject: { kind: 'invite', inviter: KONRAD, initiatorLocale: 'pt-BR' } },
    // no stored language: English
    { id: 'I1.no-locale', subject: { kind: 'invite', inviter: KONRAD } },
    { id: 'I1.long-name', subject: { kind: 'invite', inviter: EDGE.longName, initiatorLocale: 'pt-BR' } },
    { id: 'I1.address', subject: { kind: 'invite', inviter: EDGE.address } },
    // I4 badge (mock parity: en, the Foodie badge)
    { id: 'I4', subject: { kind: 'invite', inviter: KONRAD, badge: FOODIE, initiatorLocale: 'en' } },
    { id: 'I4.es-419', subject: { kind: 'invite', inviter: KONRAD, badge: FOODIE, initiatorLocale: 'es' } },
    { id: 'I4.es-AR', subject: { kind: 'invite', inviter: KONRAD, badge: FOODIE, initiatorLocale: 'es-AR' } },
    { id: 'I4.pt-BR', subject: { kind: 'invite', inviter: KONRAD, badge: FOODIE, initiatorLocale: 'pt-BR' } },
    {
        id: 'I4.long-names',
        subject: {
            kind: 'invite',
            inviter: EDGE.longName,
            badge: { ...FOODIE, name: 'Most Restaurants at Devconnect Buenos Aires' },
            initiatorLocale: 'es-AR',
        },
    },
    // PNG badge art
    {
        id: 'I4.png-art',
        subject: {
            kind: 'invite',
            inviter: KONRAD,
            badge: { code: 'OFFRAMP_USER', name: 'Offramp', art: 'badge:offramp_user.523aa2c7b04b.png' },
        },
    },

    // I2 creator, in the page's language (mock parity: es-AR, Nita)
    nita('I2', 'es-ar', 'Invitación de Nita', 'Yo cobro del exterior con Peanut.', 'Sumate con Nita'),
    nita('I2.en', 'en', 'Nita’s invite', 'I get paid from abroad with Peanut.', 'Join with Nita'),
    nita('I2.es-419', 'es-419', 'Invitación de Nita', 'Cobro del exterior con Peanut.', 'Únete con Nita'),
    nita('I2.pt-BR', 'pt-br', 'Convite da Nita', 'Eu recebo do exterior com o Peanut.', 'Entre com a Nita'),
    // a creator page without its own card: I1 with the creator as the inviter
    { id: 'I2.no-card', subject: { kind: 'creator', username: 'squirrel', locale: 'es-ar' } },
    // I3 merchant (mock parity: Stain Coffee)
    { id: 'I3', subject: { kind: 'merchant', slug: 'stain' } },
    // a photo and no logo file: no disc
    { id: 'I3.no-logo', subject: { kind: 'merchant', slug: 'badigitalnomads' } },
    // M3, an open send link, in the sender's language (mock parity: es-AR)
    { id: 'M3', subject: claim('open', OSCAR, 'es-AR') },
    { id: 'M3.en', subject: claim('open', OSCAR, 'en') },
    { id: 'M3.es-419', subject: claim('open', OSCAR, 'es-CO') },
    { id: 'M3.pt-BR', subject: claim('open', OSCAR, 'pt-BR') },
    // an API without initiatorLocale yet: English
    { id: 'M3.no-locale', subject: claim('open', OSCAR) },
    { id: 'M3.five-digit', subject: { ...claim('open', OSCAR, 'es-AR'), amount: EDGE.fiveDigitAmount } },
    { id: 'M3.long-name', subject: { ...claim('open', EDGE.longName, 'pt-BR'), amount: EDGE.fiveDigitAmount } },
    { id: 'M3.address', subject: claim('open', EDGE.address, 'en') },
    // a token that is no USD stablecoin: the site default in the sender's language
    { id: 'M3.other-token', subject: { ...claim('open', OSCAR, 'es-AR'), amount: undefined } },
    // M4, the link was collected (mock parity: es-AR), and the other closed states
    { id: 'M4', subject: claim('claimed', OSCAR, 'es-AR') },
    { id: 'M4.en', subject: claim('claimed', OSCAR, 'en') },
    { id: 'M4.es-419', subject: claim('claimed', OSCAR, 'es') },
    { id: 'M4.pt-BR', subject: claim('claimed', EDGE.longName, 'pt-BR') },
    // an API without createdAt yet: no date
    { id: 'M4.no-date', subject: { ...claim('claimed', EDGE.address), sentOn: undefined } },
    { id: 'M4.cancelled', subject: claim('cancelled', OSCAR, 'en') },
    { id: 'M4.cancelled.pt-BR', subject: claim('cancelled', OSCAR, 'pt-BR') },

    // T2, a done payment, in the payer's language (mock parity: es-AR, on pink, date only)
    { id: 'T2', subject: receipt('es-AR') },
    { id: 'T2.en', subject: receipt('en') },
    { id: 'T2.es-419', subject: receipt('es-MX') },
    { id: 'T2.pt-BR', subject: receipt('pt-BR') },
    // an API without initiatorLocale yet: English
    { id: 'T2.no-locale', subject: receipt() },
    { id: 'T2.five-digit', subject: receipt('es-AR', { amount: EDGE.fiveDigitAmount }) },
    {
        id: 'T2.long-names',
        subject: receipt('es-419', { from: EDGE.longName, to: EDGE.longEns, amount: EDGE.fiveDigitAmount }),
    },
    { id: 'T2.address', subject: receipt('en', { from: EDGE.address, to: EDGE.peanutName }) },
    { id: 'T2.request-payment', subject: receipt('en', { verb: 'request_payment' }) },
    // a Pix QR payment leads with the reais the merchant got, as the receipt page does
    {
        id: 'T2.qr-brl',
        subject: receipt('pt-BR', {
            verb: 'qr_payment',
            to: { name: 'Padaria Pão Quente' },
            amount: { amount: '503.5', currency: 'BRL' },
        }),
    },
    // not a done payment between two people: the site default in the payer's language
    { id: 'T2.pending', subject: receipt('es-AR', { status: 'pending' }) },
    { id: 'T2.withdrawal', subject: receipt('en', { verb: 'other' }) },

    // M1, a request with nothing paid yet, in the requester's language (mock parity: es-AR)
    { id: 'M1', subject: request('es-AR') },
    { id: 'M1.en', subject: request('en') },
    { id: 'M1.es-419', subject: request('es-MX') },
    { id: 'M1.pt-BR', subject: request('pt-BR', { note: 'Churrasco de sábado' }) },
    // an API without initiatorLocale yet, and a typed link with no note: English
    { id: 'M1.no-locale', subject: request(undefined, { note: undefined }) },
    { id: 'M1.five-digit', subject: request('es-AR', { asked: EDGE.fiveDigitAmount }) },
    { id: 'M1.long-name', subject: request('pt-BR', { requester: EDGE.longName, asked: EDGE.fiveDigitAmount }) },
    { id: 'M1.address', subject: request('en', { requester: EDGE.address, note: EDGE.emojiNote }) },
    { id: 'M1.long-note', subject: request('es-419', { requester: EDGE.longEns, note: EDGE.longNote }) },
    // a request asked in another currency shows that currency
    { id: 'M1.ars', subject: request('es-AR', { asked: { amount: '25000', currency: 'ARS' }, note: EDGE.cjkNote }) },
    // M2, a request someone paid into (mock parity: es-AR)
    { id: 'M2', subject: pot('es-AR') },
    { id: 'M2.en', subject: pot('en') },
    { id: 'M2.es-419', subject: pot('es-CO') },
    { id: 'M2.pt-BR', subject: pot('pt-BR') },
    { id: 'M2.no-locale', subject: pot() },
    // one payer reads in the singular; a request paid in full shows a full bar, never a receipt
    { id: 'M2.one-payer', subject: pot('en', { received: { amount: '30', currency: 'USD' }, payers: 1 }) },
    { id: 'M2.full', subject: pot('pt-BR', { received: { amount: '120', currency: 'USD' } }) },
    // the API closes a request once it is paid off: still M2 at 100 %, not the closed card
    { id: 'M2.paid-off', subject: pot('en', { status: 'closed', received: { amount: '120', currency: 'USD' } }) },
    {
        id: 'M2.five-digit',
        subject: pot('es-AR', {
            requester: EDGE.longName,
            asked: { amount: '20000', currency: 'USD' },
            received: EDGE.fiveDigitAmount,
            payers: 23,
        }),
    },
    // no amount asked: no goal line, no bar, no coin
    { id: 'M2.no-goal', subject: pot('es-AR', { asked: undefined, requester: EDGE.address }) },
    // a closed request: who asked, never the amount
    { id: 'M4.request-closed', subject: pot('es-AR', { status: 'closed' }) },
    { id: 'M4.request-closed.en', subject: pot('en', { status: 'closed' }) },
    { id: 'M4.request-closed.pt-BR', subject: request('pt-BR', { status: 'closed' }) },
    // an open request with no amount and nothing paid: the requester's profile card
    { id: 'P.request-open-amount', subject: request('es-AR', { asked: undefined }) },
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

function blogFixture(
    id: string,
    locale: string,
    title: string,
    { kicker, firstTag }: { kicker?: string; firstTag?: string }
): PreviewFixture {
    return {
        id,
        subject: {
            kind: 'blog',
            locale,
            title,
            description: title,
            canonical: `/${locale.toLowerCase()}/blog/fixture`,
            kicker,
            firstTag,
            date: '2026-03-27',
            author: 'konrad',
        },
    }
}
