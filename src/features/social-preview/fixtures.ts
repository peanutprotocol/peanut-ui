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
]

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
