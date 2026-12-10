import type { Money, Person, PreviewSubject } from './types'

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
]
