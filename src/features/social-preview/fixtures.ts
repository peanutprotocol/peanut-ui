import type { CreatorArt, Money, Person, PreviewSubject } from './types'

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

// Nita's creator card as src/features/creator-pages/link-preview.ts builds it from her registry entry;
// a creator-pages test keeps these copies equal to the registry
const NITA_ART: CreatorArt = { paper: 'e1-paper', wordmark: 'e1-nita-wordmark', cutout: 'e1-nita-cutout' }
const nita = (id: string, locale: string, title: string, line: string, cta: string): PreviewFixture => ({
    id,
    subject: { kind: 'creator', username: 'juanacervio', locale, card: { title, art: NITA_ART, line, cta } },
})
// the mock's badge: MOST_RESTAURANTS_DEVCON draws public/badges/foodie.svg
const FOODIE = { code: 'MOST_RESTAURANTS_DEVCON', name: 'Foodie' }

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
            badge: { code: 'MOST_RESTAURANTS_DEVCON', name: 'Most Restaurants at Devconnect Buenos Aires' },
            initiatorLocale: 'es-AR',
        },
    },
    // PNG badge art
    {
        id: 'I4.png-art',
        subject: { kind: 'invite', inviter: KONRAD, badge: { code: 'OFFRAMP_USER', name: 'Offramp' } },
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
]
